import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import plannerExecutorExtension, {
  COMMAND_NAME,
  DEFAULT_FORCED_REVIEW_THRESHOLD,
  DEFAULT_SYSTEM_MESSAGES,
  renderTemplate,
  resolveSettings,
  SETTINGS_KEY,
} from '../src/index.ts'

type EventHandler = (...args: any[]) => any

interface RegisteredTool {
  name: string
  execute: (toolCallId: string, params: any, signal: AbortSignal | undefined, onUpdate: unknown, ctx: ExtensionContext) => Promise<{ content: { type: string, text: string }[], details: unknown }>
}

interface RegisteredCommand {
  description?: string
  getArgumentCompletions?: (prefix: string) => { value: string, label: string }[] | null
  handler: (args: string, ctx: ExtensionContext) => Promise<void>
}

function createHarness(settings: Record<string, unknown> = {}, branch: unknown[] = []) {
  const handlers = new Map<string, EventHandler[]>()
  const tools = new Map<string, RegisteredTool>()
  const commands = new Map<string, RegisteredCommand>()
  const entries: { customType: string, data: unknown }[] = []
  const statuses: Array<[string, string | undefined]> = []
  const notices: Array<[string, string | undefined]> = []

  const pi = {
    on(event: string, handler: EventHandler) {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
    },
    registerTool(tool: RegisteredTool) {
      tools.set(tool.name, tool)
    },
    registerCommand(name: string, command: RegisteredCommand) {
      commands.set(name, command)
    },
    getSettings: () => settings,
    getAllTools: () => [
      {
        name: 'read',
        annotations: { readOnlyHint: true },
      },
      {
        name: 'edit',
        annotations: { readOnlyHint: false },
      },
      {
        name: 'write',
        annotations: { readOnlyHint: false },
      },
      {
        name: 'danger',
        annotations: { destructiveHint: true },
      },
    ],
    appendEntry(customType: string, data: unknown) {
      entries.push({ customType, data })
    },
  } as unknown as ExtensionAPI

  const ctx = {
    hasUI: true,
    ui: {
      theme: {
        fg: (_color: string, text: string) => text,
      },
      setStatus(key: string, text: string | undefined) {
        statuses.push([key, text])
      },
      notify(message: string, level?: string) {
        notices.push([message, level])
      },
    },
    sessionManager: {
      getBranch: () => branch,
    },
  } as unknown as ExtensionContext

  plannerExecutorExtension(pi)

  const emit = (event: string, payload: unknown) => {
    const list = handlers.get(event) ?? []
    let last: unknown
    for (const handler of list) {
      last = handler(payload, ctx)
    }
    return last
  }

  return {
    tools,
    commands,
    entries,
    statuses,
    notices,
    emit,
    ctx,
  }
}

describe('settings & templates', () => {
  it('defaults to Google Orchestrator settings', () => {
    const resolved = resolveSettings({})
    expect(resolved.forcedReviewThreshold).toBe(DEFAULT_FORCED_REVIEW_THRESHOLD)
    expect(resolved.systemMessages).toEqual(DEFAULT_SYSTEM_MESSAGES)
  })

  it('reads overrides from Pi settings["planner-executor"]', () => {
    const resolved = resolveSettings({
      [SETTINGS_KEY]: {
        forcedReviewThreshold: 5,
        systemMessages: {
          exitPlanMode: 'Execute: {{plan}}',
        },
      },
    })
    expect(resolved.forcedReviewThreshold).toBe(5)
    expect(resolved.systemMessages.exitPlanMode).toBe('Execute: {{plan}}')
    expect(resolved.systemMessages.planReviewDue).toBe(DEFAULT_SYSTEM_MESSAGES.planReviewDue)
  })

  it('renders placeholders safely and appends fallback block when placeholder is omitted', () => {
    expect(renderTemplate('Plan: {{plan}}', { plan: 'keep $& literal' })).toBe('Plan: keep $& literal')
    expect(
      renderTemplate('Custom header', { plan: 'step 1' }, { key: 'plan', tag: 'plan' }),
    ).toBe('Custom header\n\n<plan>\nstep 1\n</plan>')
  })
})

describe('plan & execute state machine', () => {
  it('gates edits in plan mode, enforces forced review threshold, and hands back', async () => {
    const { tools, emit, ctx, statuses } = createHarness({
      [SETTINGS_KEY]: { forcedReviewThreshold: 2 },
    })

    const sections: Record<string, string> = {}
    emit('before_agent_start', {
      messageType: 'user',
      systemPromptOptions: { sections },
    })
    expect(sections.plan_execute_protocol).toBe(DEFAULT_SYSTEM_MESSAGES.planExecuteProtocol)
    expect(statuses.at(-1)).toEqual(['planner-executor', 'planner-executor: on (plan)'])

    expect(emit('tool_call', { toolName: 'edit' })).toMatchObject({ block: true })
    expect(emit('tool_call', { toolName: 'write' })).toMatchObject({ block: true })
    expect(emit('tool_call', { toolName: 'danger' })).toMatchObject({ block: true })
    expect(emit('tool_call', { toolName: 'enter_plan_mode' })).toMatchObject({ block: true })
    expect(emit('tool_call', { toolName: 'read' })).toBeUndefined()
    expect(emit('tool_call', { toolName: 'exit_plan_mode' })).toBeUndefined()

    emit('turn_start', { turnIndex: 0 })
    const exitResult = await tools.get('exit_plan_mode')!.execute('c1', { plan: '1. Edit foo.ts' }, undefined, undefined, ctx)
    expect(exitResult.content[0]?.text).toContain('Plan mode is off')
    expect(exitResult.content[0]?.text).toContain('1. Edit foo.ts')
    expect(statuses.at(-1)).toEqual(['planner-executor', 'planner-executor: on (exec 0/2)'])

    expect(emit('turn_end', {
      outcome: 'completed',
      toolResults: [{}],
      entries: [],
    })).toBeUndefined()
    expect(emit('tool_call', { toolName: 'edit' })).toBeUndefined()
    expect(emit('tool_call', { toolName: 'exit_plan_mode' })).toMatchObject({ block: true })

    emit('turn_start', { turnIndex: 1 })
    const turn1 = emit('turn_end', {
      outcome: 'completed',
      toolResults: [{}],
      entries: [],
    }) as { entries: any[] }
    expect(turn1.entries.some(e => e.type === 'custom_message')).toBe(false)

    emit('turn_start', { turnIndex: 2 })
    const turn2 = emit('turn_end', {
      outcome: 'completed',
      toolResults: [{}],
      entries: [],
    }) as { entries: any[] }
    const reviewDue = turn2.entries.find(e => e.type === 'custom_message')
    expect(reviewDue?.content).toContain('[plan review due] 2 invocations')
    expect(statuses.at(-1)).toEqual(['planner-executor', 'planner-executor: on (exec 2/2, review due)'])
    expect(emit('tool_call', { toolName: 'edit' })).toMatchObject({ block: true })
    expect(emit('tool_call', { toolName: 'read' })).toMatchObject({ block: true })
    expect(emit('tool_call', { toolName: 'enter_plan_mode' })).toBeUndefined()

    emit('turn_start', { turnIndex: 3 })
    const enterResult = await tools.get('enter_plan_mode')!.execute('c2', { reason: 'Done step 1' }, undefined, undefined, ctx)
    expect(enterResult.content[0]?.text).toContain('[plan review]')
    expect(enterResult.content[0]?.text).toContain('Done step 1')
    expect(emit('tool_call', { toolName: 'edit' })).toMatchObject({ block: true })
    expect(statuses.at(-1)).toEqual(['planner-executor', 'planner-executor: on (plan)'])
  })

  it('toggles via /planner-executor on|off and updates status indicator', async () => {
    const { commands, emit, ctx, statuses, notices } = createHarness()
    const cmd = commands.get(COMMAND_NAME)!

    expect(cmd.getArgumentCompletions?.('o')).toEqual([
      { value: 'on', label: 'on' },
      { value: 'off', label: 'off' },
    ])

    await cmd.handler('off', ctx)
    expect(statuses.at(-1)).toEqual(['planner-executor', 'planner-executor: off'])
    expect(notices.at(-1)).toEqual(['planner-executor: off', 'info'])

    const sections: Record<string, string> = { plan_execute_protocol: 'stale' }
    emit('before_agent_start', {
      messageType: 'user',
      systemPromptOptions: { sections },
    })
    expect(sections.plan_execute_protocol).toBeUndefined()
    expect(emit('tool_call', { toolName: 'edit' })).toBeUndefined()
    expect(emit('tool_call', { toolName: 'exit_plan_mode' })).toMatchObject({ block: true })

    await cmd.handler('on', ctx)
    expect(statuses.at(-1)).toEqual(['planner-executor', 'planner-executor: on (plan)'])
    expect(emit('tool_call', { toolName: 'edit' })).toMatchObject({ block: true })

    await cmd.handler('', ctx)
    expect(notices.at(-1)?.[1]).toBe('warning')
  })

  it('restores state from session branch and handles steering interrupts', () => {
    const { emit, statuses } = createHarness({}, [
      {
        type: 'custom',
        customType: 'planner-executor-state',
        data: {
          enabled: true,
          mode: 'execute',
          execTurns: 4,
          reviewDue: false,
          plan: 'ship it',
        },
      },
    ])
    emit('session_start', { reason: 'resume' })
    expect(statuses.at(-1)).toEqual(['planner-executor', 'planner-executor: on (exec 4/30)'])
    expect(emit('tool_call', { toolName: 'edit' })).toBeUndefined()

    emit('input', { source: 'interactive', streamingBehavior: 'steer', text: 'wait stop' })
    expect(emit('tool_call', { toolName: 'edit' })).toMatchObject({ block: true })
    const turnEnd = emit('turn_end', { outcome: 'completed', toolResults: [], entries: [] }) as { entries: any[] }
    expect(turnEnd.entries.some(e => e.type === 'custom_message' && e.content.includes('[plan review]'))).toBe(true)
  })
})

describe('pi runtime smoke test', () => {
  it('loads the command and status indicator cleanly in Pi RPC mode', () => {
    const result = spawnSync('./node_modules/.bin/pi', [
      '--offline',
      '--mode',
      'rpc',
      '--no-session',
      '--no-extensions',
      '--no-mcp',
      '--no-skills',
      '--no-context-files',
      '-e',
      './src/index.ts',
    ], {
      input: `${JSON.stringify({ type: 'get_commands' })}\n`,
      encoding: 'utf8',
      timeout: 30_000,
    })

    expect(result.status).toBe(0)
    const messages = result.stdout
      .trim()
      .split('\n')
      .map(line => JSON.parse(line) as Record<string, unknown>)
    expect(messages).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'extension_ui_request',
        method: 'setStatus',
        statusKey: SETTINGS_KEY,
        statusText: expect.stringContaining('planner-executor: on'),
      }),
      expect.objectContaining({
        type: 'response',
        command: 'get_commands',
        success: true,
        data: expect.objectContaining({
          commands: expect.arrayContaining([
            expect.objectContaining({ name: COMMAND_NAME, source: 'extension' }),
          ]),
        }),
      }),
    ]))
  }, 35_000)
})
