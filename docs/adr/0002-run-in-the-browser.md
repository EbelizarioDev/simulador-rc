# Run in the browser

The simulator ships as a browser application (WebGL/WebGPU), not a desktop install.
The beginner-facing promise is that trying it costs nothing: a link opens and you are
flying, with no installer, no account and no download. That matters more than the
fidelity a native engine would buy, because v1 covers fixed-wing aircraft only — the
helicopter fidelity bar that pushes simulators toward native engines is out of scope.
A real radio or a console controller arrives through the Gamepad API as a standard HID
device, so no driver work is lost by staying in the browser.

## Considered Options

- **Native desktop (Godot/Unity)**: higher ceiling on physics and rendering, but it
  reinstates exactly the friction the product exists to remove, and it is harder to
  share with a friend who is curious.
- **Browser (chosen)**: zero install, one link, HID input via the Gamepad API.

## Consequences

Desktop remains reachable later by wrapping the same code (Tauri), while the reverse —
starting native and porting to the browser — is a rewrite. The content pipeline should
assume glTF so assets stay portable. Performance budgets are set by the weakest browser
we support, not by the developer's machine.
