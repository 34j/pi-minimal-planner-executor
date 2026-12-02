import type {
  ExtensionAPI,
  ExtensionContext,
  SessionBoundaryDraft,
} from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'

export const SETTINGS_KEY = 'planner-executor'
export const COMMAND_NAME = 'planner-executor'
export const DEFAULT_FORCED_REVIEW_THRESHOLD = 30

const STATE_ENTRY_TYPE = 'planner-executor-state'
const NOTICE_MESSAGE_TYPE = 'planner-executor-notice'
const STATUS_KEY = 'planner-executor'
const WRITE_TOOLS = new Set(['edit', 'write'])
const COMMAND_OPTIONS = ['on', 'off'] as const

export type Phase = 'plan' | 'execute'

export interface PlannerExecutorSystemMessages {
  /** System prompt section describing the plan & execute protocol. */
  planExecuteProtocol: string
  /** Message returned when exiting plan mode (`{{plan}}` placeholder). */
  exitPlanMode: string
  /** Message injected when forced review is due (`{{threshold}}` placeholder). */
  planReviewDue: string
  /** Message returned/injected when entering plan mode for review (`{{report}}` placeholder). */
  planReview: string
}

export interface PlannerExecutorSettings {
  /** Execution turns before forcing a plan review (`0` disables). */
  forcedReviewThreshold: number
  /** Configurable system messages, defaulting to Antigravity Orchestrator's messages. */
  systemMessages: PlannerExecutorSystemMessages
}

export interface PlannerExecutorState {
  enabled: boolean
  mode: Phase
  execTurns: number
  reviewDue: boolean
  plan?: string
}

export const DEFAULT_SYSTEM_MESSAGES: Readonly<PlannerExecutorSystemMessages> = {
  planExecuteProtocol: [
    'Plan mode is on at the start of each user request. Editing tools (`edit`, `write`) are refused until `exit_plan_mode` is called.',
    '',
    'Do not exit plan mode when the request needs nothing done — a question, a review, an explanation. Answer it directly instead. Anything that does something — an edit, or an action with effects outside the workspace — goes to execution through `exit_plan_mode`, however small.',
    '',
    'Read files or run observing commands to prepare a concrete plan, then call `exit_plan_mode` with the plan. While executing, carry out the plan without improvising past it, and hand back with `enter_plan_mode` if a step fails twice, an assumption breaks, an unplanned decision arises, or a scheduled plan review comes due.',
  ].join('\n'),
  exitPlanMode: [
    'Plan mode is off: this turn runs on the execution model. Carry out the plan below now, without re-planning it. Hand back with enter_plan_mode as soon as a step fails twice, the plan assumed something that is not so, or you would have to decide something the plan did not — do not improvise past the plan.',
    '',
    '<plan>',
    '{{plan}}',
    '</plan>',
  ].join('\n'),
  planReviewDue:
    '[plan review due] {{threshold}} invocations of the execution model have run since the plan was handed off, and the planning model reviews execution on that cadence. Call `enter_plan_mode` now, with a status report as its reason: which plan steps are done, what verifications ran and what they showed, any repeated failures, any work outside the plan, and what remains. Do not call any other tool first; other tools are refused until you have handed back. the planning model will return a plan to continue from, or stop if the task is complete.',
  planReview: [
    '[plan review] Plan mode is on: this turn runs on the planning model. the execution model handed back with the report below — because it needed a decision, because a scheduled review came due, or because the user wrote while it was working. Editing tools are refused until `exit_plan_mode` is called.',
    '',
    'Review the execution so far against the plan (and against the user\'s new message, if there is one): read files or run observing commands if you need to check. Then do exactly one of:',
    '- Execution is on track, or the question has an answer: hand back with `exit_plan_mode` and the remaining steps (it can be short), noting what is already done; the next turn runs on the execution model, which picks up where it left off.',
    '- Execution has drifted or the plan was wrong: hand back with `exit_plan_mode` and a revised plan that says what to undo, what to do instead, and how to verify it.',
    '- The task is complete and verified, or the user asked to stop: report that to the user and stop.',
    'Do not carry out the plan yourself; that is the execution model\'s job.',
    '',
    'Report from the execution model:',
    '',
    '<report>',
    '{{report}}',
    '</report>',
  ].join('\n'),
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Resolve `"planner-executor"` settings from Pi's effective settings object. */
export function resolveSettings(piSettings: unknown): PlannerExecutorSettings {
  const raw = isRecord(piSettings)
    ? piSettings[SETTINGS_KEY]
    : undefined
  const section = isRecord(raw)
    ? raw
    : {}

  const rawThreshold = section.forcedReviewThreshold
  const forcedReviewThreshold = typeof rawThreshold === 'number'
    && Number.isInteger(rawThreshold)
    && rawThreshold >= 0
    ? rawThreshold
    : DEFAULT_FORCED_REVIEW_THRESHOLD

  const rawMessages = isRecord(section.systemMessages)
    ? section.systemMessages
    : {}
  const pickMessage = (key: keyof PlannerExecutorSystemMessages): string =>
    typeof rawMessages[key] === 'string'
      ? rawMessages[key]
      : DEFAULT_SYSTEM_MESSAGES[key]

  return {
    forcedReviewThreshold,
    systemMessages: {
      planExecuteProtocol: pickMessage('planExecuteProtocol'),
      exitPlanMode: pickMessage('exitPlanMode'),
      planReviewDue: pickMessage('planReviewDue'),
      planReview: pickMessage('planReview'),
    },
  }
}

/** Render `{{key}}` placeholders without interpreting `$` replacement patterns. */
export function renderTemplate(
  template: string,
  values: Readonly<Record<string, string>>,
  fallbackBlock?: { key: string, tag: string },
): string {
  let rendered = template
  for (const [key, value] of Object.entries(values)) {
    rendered = rendered.replaceAll(`{{${key}}}`, () => value)
  }
  if (fallbackBlock && !template.includes(`{{${fallbackBlock.key}}}`)) {
    const value = values[fallbackBlock.key] ?? ''
    if (value.length > 0) {
      rendered = `${rendered}\n\n<${fallbackBlock.tag}>\n${value}\n</${fallbackBlock.tag}>`
    }
  }
  return rendered
}

function createInitialState(enabled = true): PlannerExecutorState {
  return {
    enabled,
    mode: 'plan',
    execTurns: 0,
    reviewDue: false,
  }
}

function parseState(value: unknown): PlannerExecutorState | undefined {
  if (!isRecord(value))
    return undefined
  const mode = value.mode
  if (mode !== 'plan' && mode !== 'execute')
    return undefined
  const rawExecTurns = value.execTurns
  const execTurns = typeof rawExecTurns === 'number'
    && Number.isInteger(rawExecTurns)
    && rawExecTurns >= 0
    ? rawExecTurns
    : 0
  const state: PlannerExecutorState = {
    enabled: value.enabled !== false,
    mode,
    execTurns,
    reviewDue: value.reviewDue === true,
  }
  const plan = value.plan
  if (typeof plan === 'string') {
    state.plan = plan
  }
  return state
}

function restoreStateFromBranch(ctx: ExtensionContext): PlannerExecutorState {
  const branch = ctx.sessionManager.getBranch()
  for (let i = branch.length - 1; i >= 0; i--) {
    const entry = branch[i]
    if (entry && entry.type === 'custom' && entry.customType === STATE_ENTRY_TYPE) {
      const restored = parseState(entry.data)
      if (restored)
        return restored
    }
  }
  return createInitialState()
}

export default function plannerExecutorExtension(pi: ExtensionAPI): void {
  let state: PlannerExecutorState = createInitialState()
  let transitionedThisTurn: 'to_execute' | 'to_plan' | null = null
  let pendingSteeringReview = false

  const getSettings = (): PlannerExecutorSettings => resolveSettings(pi.getSettings())

  const updateStatus = (ctx: ExtensionContext): void => {
    if (!ctx.hasUI)
      return
    if (!state.enabled) {
      ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg('muted', `${STATUS_KEY}: off`))
      return
    }
    const { forcedReviewThreshold } = getSettings()
    if (state.mode === 'plan') {
      ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg('warning', `${STATUS_KEY}: on (plan)`))
      return
    }
    const counter = forcedReviewThreshold > 0
      ? `${state.execTurns}/${forcedReviewThreshold}`
      : `${state.execTurns}`
    const phase = state.reviewDue
      ? `exec ${counter}, review due`
      : `exec ${counter}`
    ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg(state.reviewDue ? 'warning' : 'accent', `${STATUS_KEY}: on (${phase})`))
  }

  const syncFromBranch = (ctx: ExtensionContext): void => {
    state = restoreStateFromBranch(ctx)
    transitionedThisTurn = null
    pendingSteeringReview = false
    updateStatus(ctx)
  }

  pi.registerCommand(COMMAND_NAME, {
    description: 'Enable or disable planner-executor mode (on|off)',
    getArgumentCompletions(argumentPrefix) {
      const prefix = argumentPrefix.trim().toLowerCase()
      const matches = COMMAND_OPTIONS.filter(option => option.startsWith(prefix))
      return matches.length > 0
        ? matches.map(option => ({ value: option, label: option }))
        : null
    },
    async handler(args, ctx) {
      const arg = args.trim().toLowerCase()
      if (arg !== 'on' && arg !== 'off') {
        ctx.ui.notify(
          `Usage: /${COMMAND_NAME} on|off (currently ${state.enabled ? 'on' : 'off'})`,
          'warning',
        )
        return
      }
      const enabled = arg === 'on'
      state = createInitialState(enabled)
      transitionedThisTurn = null
      pendingSteeringReview = false
      pi.appendEntry(STATE_ENTRY_TYPE, state)
      updateStatus(ctx)
      ctx.ui.notify(`${STATUS_KEY}: ${arg}`, 'info')
    },
  })

  pi.on('session_start', (_event, ctx) => syncFromBranch(ctx))
  pi.on('session_tree', (_event, ctx) => syncFromBranch(ctx))

  pi.on('input', (event, ctx) => {
    if (state.enabled && event.source !== 'extension' && event.streamingBehavior === 'steer' && state.mode === 'execute') {
      state = {
        enabled: true,
        mode: 'plan',
        execTurns: 0,
        reviewDue: false,
        ...(state.plan !== undefined
          ? { plan: state.plan }
          : {}),
      }
      pendingSteeringReview = true
      pi.appendEntry(STATE_ENTRY_TYPE, state)
      updateStatus(ctx)
    }
    return { action: 'continue' }
  })

  pi.on('before_agent_start', (event, ctx) => {
    if (!state.enabled) {
      delete event.systemPromptOptions.sections.plan_execute_protocol
      return
    }

    const settings = getSettings()
    event.systemPromptOptions.sections.plan_execute_protocol = settings.systemMessages.planExecuteProtocol

    if (event.messageType === 'user') {
      state = createInitialState(true)
      transitionedThisTurn = null
      pendingSteeringReview = false
      pi.appendEntry(STATE_ENTRY_TYPE, state)
      updateStatus(ctx)
    }
  })

  pi.on('turn_start', () => {
    transitionedThisTurn = null
  })

  pi.on('tool_call', (event) => {
    if (!state.enabled) {
      if (event.toolName === 'exit_plan_mode' || event.toolName === 'enter_plan_mode') {
        return {
          block: true,
          reason: `${STATUS_KEY} is off.`,
        }
      }
      return undefined
    }

    if (state.mode === 'plan') {
      if (event.toolName === 'enter_plan_mode') {
        return {
          block: true,
          reason: 'Already in plan mode.',
        }
      }
      if (event.toolName === 'exit_plan_mode') {
        return undefined
      }
      const toolInfo = pi.getAllTools().find(tool => tool.name === event.toolName)
      if (WRITE_TOOLS.has(event.toolName) || toolInfo?.annotations?.destructiveHint === true) {
        return {
          block: true,
          reason: `Editing tools are refused while plan mode is on (${event.toolName}). Call exit_plan_mode with a plan first.`,
        }
      }
      return undefined
    }

    if (event.toolName === 'exit_plan_mode') {
      return {
        block: true,
        reason: 'Already in execution mode; exit_plan_mode is only valid in plan mode.',
      }
    }

    if (state.reviewDue && event.toolName !== 'enter_plan_mode') {
      return {
        block: true,
        reason: 'Plan review is due. Call enter_plan_mode with a status report first; other tools are refused until you have handed back.',
      }
    }

    return undefined
  })

  pi.registerTool({
    name: 'exit_plan_mode',
    label: 'Exit Plan Mode',
    description: 'Exit plan mode and start executing the given plan.',
    promptSnippet: 'Exit plan mode and hand off a concrete plan for execution.',
    parameters: Type.Object({
      plan: Type.String({ description: 'Concrete implementation plan to execute.' }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const settings = getSettings()
      state = {
        enabled: true,
        mode: 'execute',
        execTurns: 0,
        reviewDue: false,
        plan: params.plan,
      }
      transitionedThisTurn = 'to_execute'
      pendingSteeringReview = false
      pi.appendEntry(STATE_ENTRY_TYPE, state)
      updateStatus(ctx)

      const text = renderTemplate(
        settings.systemMessages.exitPlanMode,
        { plan: params.plan },
        { key: 'plan', tag: 'plan' },
      )
      return {
        content: [
          { type: 'text', text },
        ],
        details: { mode: state.mode },
      }
    },
  })

  pi.registerTool({
    name: 'enter_plan_mode',
    label: 'Enter Plan Mode',
    description: 'Hand back from execution to plan mode for review or re-planning.',
    promptSnippet: 'Hand back from execution to plan mode with a status report.',
    parameters: Type.Object({
      reason: Type.String({ description: 'Status report or reason for returning to plan mode.' }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const settings = getSettings()
      state = {
        enabled: true,
        mode: 'plan',
        execTurns: 0,
        reviewDue: false,
        ...(state.plan !== undefined
          ? { plan: state.plan }
          : {}),
      }
      transitionedThisTurn = 'to_plan'
      pendingSteeringReview = false
      pi.appendEntry(STATE_ENTRY_TYPE, state)
      updateStatus(ctx)

      const text = renderTemplate(
        settings.systemMessages.planReview,
        { report: params.reason },
        { key: 'report', tag: 'report' },
      )
      return {
        content: [
          { type: 'text', text },
        ],
        details: { mode: state.mode },
      }
    },
  })

  pi.on('turn_end', (event, ctx) => {
    const transition = transitionedThisTurn
    transitionedThisTurn = null

    if (!state.enabled || event.outcome !== 'completed')
      return undefined

    const settings = getSettings()
    const nextEntries: SessionBoundaryDraft[] = [...event.entries]
    let changed = false

    if (pendingSteeringReview) {
      pendingSteeringReview = false
      nextEntries.push({
        type: 'custom_message',
        customType: NOTICE_MESSAGE_TYPE,
        content: renderTemplate(
          settings.systemMessages.planReview,
          { report: 'User sent a message while execution was in progress.' },
          { key: 'report', tag: 'report' },
        ),
        display: false,
      })
      changed = true
    }

    if (state.mode === 'execute' && transition === null) {
      state = {
        ...state,
        execTurns: state.execTurns + 1,
      }
      const threshold = settings.forcedReviewThreshold
      const shouldForceReview = threshold > 0
        && state.execTurns >= threshold
        && !state.reviewDue
        && event.toolResults.length > 0

      if (shouldForceReview) {
        state = { ...state, reviewDue: true }
        nextEntries.push({
          type: 'custom_message',
          customType: NOTICE_MESSAGE_TYPE,
          content: renderTemplate(settings.systemMessages.planReviewDue, {
            threshold: String(threshold),
          }),
          display: false,
        })
      }

      nextEntries.push({
        type: 'custom',
        customType: STATE_ENTRY_TYPE,
        data: { ...state },
      })
      changed = true
      updateStatus(ctx)
    }

    return changed
      ? { entries: nextEntries }
      : undefined
  })
}
