Output "images/demo.gif"

Set Shell "bash"
Set FontFamily "Fira Code"
Set FontSize 15
Set Width 1000
Set Height 640
Set Padding 14
Set Framerate 24
Set TypingSpeed 40ms
Set Theme { "name": "Foot", "black": "#242424", "red": "#f62b5a", "green": "#47b413", "yellow": "#e3c401", "blue": "#24acd4", "magenta": "#f2affd", "cyan": "#13c299", "white": "#e6e6e6", "brightBlack": "#616161", "brightRed": "#ff4d51", "brightGreen": "#35d450", "brightYellow": "#e9e836", "brightBlue": "#5dc5f8", "brightMagenta": "#feabf2", "brightCyan": "#24dfc4", "brightWhite": "#ffffff", "background": "#242424", "foreground": "#ffffff", "selectionBackground": "#616161", "cursor": "#ffffff" }

Hide
Type "bash images/run-demo.sh"
Enter
Wait+Screen@25s /planner-executor: on \(plan\)/
Sleep 400ms
Show

Sleep 800ms
Type "Fix the bug in math.js."
Enter

Wait+Screen@60s /planner-executor: on \(exec/
Wait+Screen@60s /planner-executor: on \(exec [1-9]/
Wait+Screen@60s /Fixed|fixed|Updated|updated/
Sleep 3000ms

Type "/planner-executor off"
Sleep 200ms
Enter
Sleep 200ms
Enter
Wait+Screen@10s /planner-executor: off/
Sleep 1500ms

Type "/planner-executor on"
Sleep 200ms
Enter
Sleep 200ms
Enter
Wait+Screen@10s /planner-executor: on \(plan\)/
Sleep 1800ms

Hide
Ctrl+C
Sleep 200ms
Ctrl+C
Sleep 300ms
