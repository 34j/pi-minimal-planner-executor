# pi-minimal-planner-executor

[![npm package][npm-img]][npm-url]
[![Build Status][build-img]][build-url]
[![Downloads][downloads-img]][downloads-url]
[![Issues][issues-img]][issues-url]
[![Code Coverage][codecov-img]][codecov-url]
[![Commitizen Friendly][commitizen-img]][commitizen-url]
[![Semantic Release][semantic-release-img]][semantic-release-url]

---

**📘Documentation**: [https://34j.github.io/pi-minimal-planner-executor/](https://34j.github.io/pi-minimal-planner-executor/)

**📦️NPM Package**: [https://www.npmjs.com/package/pi-minimal-planner-executor](https://www.npmjs.com/package/pi-minimal-planner-executor)

---

Minimal plan & execute pattern (Plan -> Execute -> Plan -> Execute -> ...) in Pi like Orchestrator in Antigravity.

Uses only single agent and the context is shared.

![Demo](./images/demo.gif)

## Installation

```sh
pi install npm:pi-minimal-planner-executor
```

## Usage

Toggle with `/planner-executor on` or `/planner-executor off`. The footer displays a `planner-executor` status indicator (`on` / `off`).

## Configuration

Configure under the `"planner-executor"` key in `~/.pi/agent/settings.json` (or `.pi/settings.json`):

```json
{
  "planner-executor": {
    "forcedReviewThreshold": 30,
    "systemMessages": {
      "planExecuteProtocol": "...",
      "exitPlanMode": "... {{plan}} ...",
      "planReviewDue": "... {{threshold}} ...",
      "planReview": "... {{report}} ..."
    }
  }
}
```

[build-img]:https://github.com/34j/pi-minimal-planner-executor/actions/workflows/release.yml/badge.svg
[build-url]:https://github.com/34j/pi-minimal-planner-executor/actions/workflows/release.yml
[downloads-img]:https://img.shields.io/npm/dt/pi-minimal-planner-executor
[downloads-url]:https://www.npmtrends.com/pi-minimal-planner-executor
[npm-img]:https://img.shields.io/npm/v/pi-minimal-planner-executor
[npm-url]:https://www.npmjs.com/package/pi-minimal-planner-executor
[issues-img]:https://img.shields.io/github/issues/34j/pi-minimal-planner-executor
[issues-url]:https://github.com/34j/pi-minimal-planner-executor/issues
[codecov-img]:https://codecov.io/gh/34j/pi-minimal-planner-executor/branch/main/graph/badge.svg
[codecov-url]:https://codecov.io/gh/34j/pi-minimal-planner-executor
[semantic-release-img]:https://img.shields.io/badge/%20%20%F0%9F%93%A6%F0%9F%9A%80-semantic--release-e10079.svg
[semantic-release-url]:https://github.com/semantic-release/semantic-release
[commitizen-img]:https://img.shields.io/badge/commitizen-friendly-brightgreen.svg
[commitizen-url]:http://commitizen.github.io/cz-cli/
