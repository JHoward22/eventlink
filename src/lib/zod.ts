import { z } from "zod";

// Zod normally probes `new Function` to speed up validation. The app's Content Security Policy
// (rightly) forbids eval, so the probe is blocked and Chrome logs a CSP issue on every load. Zod
// works the same without it.
z.config({ jitless: true });

export { z };
