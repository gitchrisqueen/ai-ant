# Security

Report a problem privately with **Report a vulnerability** on this repository's Security tab.
If that button is not there, open an issue that only asks for a private contact, and put no details in it.

This is a prototype. Only the latest release and the `main` branch get fixes.

What matters most here:

- An Arena entry or a results file is data from someone else. It must never run as code or be inserted as HTML.
- The page fetches its own files. The optional AI model downloads a model and its runtime from outside,
  and only after the visitor agrees.
- CI cancels a pull request run when a newer one replaces it. Each commit on `main` gets its own run.
