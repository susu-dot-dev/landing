# UI & UX Design Guidance

This frontend is an illustrated, spatial experience — not a CRUD dashboard of tables and scattered action buttons. Every feature must balance an evocative hand-drawn world with disciplined, unmistakable usability.

## 1. Spatial Orientation and Zoom as the Core Motif

- **Navigate by zooming in and out.** Treat the product as a spatial world with clear scales: zoom out to the map to see top-level landmarks (API keys, organizations, sandboxes), and zoom in to enter a specific space (an organization, a detail view, a workspace).
- **Use layers intentionally.** Map layers are a reusable way to switch what is shown at the current scale without piling unrelated items onto the screen at once.
- **Never invent false groupings.** Spatial placement must reflect real domain relationships. Do not cluster unrelated people or records under arbitrary map locations (such as placing organization members into unrelated cities) in a way that implies a logical grouping that does not exist.

## 2. Immersive Visuals, Plain Product Language

- **Call things what they are.** The illustration style is warm and semi-game-like, but the copy must be direct, literal, and unambiguous.
- Use standard product terms: _API keys_, _Organizations_, _Members_, _Admins_, _Sandboxes_, _New sandbox_, _Search members_, _Revoke member_.
- Avoid playful or metaphorical UI copy (_"Chart sandbox"_, _"Call out to a soot"_, _"1 answered"_, _"Departed"_, _"Isle"_). Users should never have to decode a metaphor to understand what an action does.

## 3. Hierarchical, Anchored Control Surfaces

- **Design for eye tracking first.** Illustrated backgrounds are visually rich, so users need an unmistakable focal anchor for where to look and how to act.
- **Keep controls grouped and hierarchical.** Place primary navigation, context, and search in one predictable, cohesive control surface rather than scattering pills and inputs across opposite edges of the screen.
- **Verify every viewport.** Control surfaces must adapt cleanly to narrow viewports without clipping, overlapping the map's primary landmarks, or hiding key actions like search.

## 4. Progressive Disclosure and Purposeful UI

- **Start with first-order choices.** Identify the single primary decision a user needs to make at each level (for example, choosing an organization or sandbox on the map), and reveal secondary details and actions only after they drill in.
- **Every element must justify its presence.** Before putting a badge, count, status indicator, or metadata field on screen, ask what user decision it informs. Keep debug information, internal IDs, and secondary metadata off top-level bars and surfaces.

## 5. Visual Exploration Before Deep Plumbing

- **Explore visually early.** When designing a new flow, get realistic mock data running and inspect the actual rendered experience in a live browser — at both desktop and narrow viewports — before locking in deep technical abstractions or exhaustive test suites.
- Evaluate hierarchy, eye flow, spacing, and responsiveness visually, and iterate until the spatial flow feels natural.

## 6. Hand-Drawn Ink-Scape Craft

- **Preserve the hand-inked aesthetic.** Everything belongs to the same ink-and-paper world: organic brushwork, subtle paper grain, editorial serif headings paired with clean UI typography, and palette-matched soot illustrations across `sumi`, `twilight`, and `nocturne`.
- **Avoid sterile computer-drawn clip-art.** Do not introduce rigid geometric primitives (ruler-straight decorative lines, simple triangles for mountains, generic vector clip-art) that break the hand-drawn illusion.

## 7. Cohesive UX Polish

- **Choreograph surfaces as a system.** Do not default to slapping disconnected modal popups over the canvas. Consider where inspectors, sheets, and dialogs live, how they open and dismiss, how they preserve spatial context, and how they work together across zoom levels.
- Keep transitions calm, respect `prefers-reduced-motion`, and ensure full keyboard accessibility (`Escape` to dismiss or step back, clear focus management, and high-contrast/forced-colors support).
