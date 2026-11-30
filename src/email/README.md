# CIRCArt sign-in emails

Supabase sends these emails; their HTML lives in the Supabase dashboard, not in the app code. Each email is in ONE language (Admin, 30 Nov 2026): German if the account's metadata has `lang: "de"`, otherwise English. The app saves `lang` when a code is requested and again after signing in (`online.js`, `mailLang()`).

## Setup in Supabase

1. Open the target Supabase project (preview or production) → **Authentication → Sign In / Providers** and turn on **Anonymous sign-ins** and **Email**. Keep **Email OTP expiration** at `3600` seconds (1 hour) to match the template text.
2. Under **Authentication → URL Configuration**, set **Site URL** and **Redirect URLs**:
   - Site (since 30 Nov 2026 the preview is the public site): `https://circart.langschwerts.de/` and `https://circart.langschwerts.de/**` (keep the old `https://nambatu.github.io/circart-preview/**` in the redirect list for a while)
   - Production: `https://YOUR-GAME-DOMAIN/` and `https://YOUR-GAME-DOMAIN/**`
3. Under **Authentication → Emails → Templates**, for each row below set the **Subject** and replace the entire **Message body** with the matching file (switch to the Source / HTML view):

| Template in Supabase | File | Subject |
|---|---|---|
| Confirm sign up | `confirm-signup.html` | `{{ $de := false }}{{ with .Data }}{{ $de = eq (printf "%v" .lang) "de" }}{{ end }}{{ if $de }}Dein CIRCArt-Code{{ else }}Your CIRCArt code{{ end }}` |
| Magic link or OTP | `magic-link.html` | same as above |
| Change email address | `change-email.html` | `{{ $de := false }}{{ with .Data }}{{ $de = eq (printf "%v" .lang) "de" }}{{ end }}{{ if $de }}Bestätige deine E-Mail{{ else }}Confirm your email{{ end }}` |

If a subject ever arrives with the `{{ … }}` text visible, use the plain English subject instead (`Your CIRCArt code` / `Confirm your email`). The templates were tested with Go's html/template for lang de, en, missing and no metadata at all.

## Important details

- **`{{ .Token }}` vs `{{ .ConfirmationURL }}`:** `{{ .Token }}` is the 6-digit OTP code the player types into the app (works across devices and browsers). `{{ .ConfirmationURL }}` is the magic link (only completes sign-in in the same browser session that requested it). Keep both placeholders in every template.
- **Logo URL:** the files in this folder point at the app icon on the public site (`https://circart.langschwerts.de/icons/icon-192.png`).
- **Inactivity warning emails:** `inactivity-warning-en.html` and `inactivity-warning-de.html` are standalone HTML bodies for the 30-day reminder before removing an email account after 24 months of inactivity (task 56b). They already point at `https://circart.langschwerts.de/`. Suggested subjects: `Your CIRCArt account will be removed in 30 days` (EN) and `Dein CIRCArt-Konto wird in 30 Tagen gelöscht` (DE).
- **Sender (Admin, 30 Nov 2026): Brevo, free plan** (300 emails a day, EU company). Sender `CIRCArt <circart@langschwerts.de>`. Supabase → Authentication → Emails → SMTP Settings: host `smtp-relay.brevo.com`, port `587`, username = the Brevo SMTP login, password = a Brevo SMTP key (never in this repo). Supabase → Rate Limits: emails per hour about 100. In Brevo, open and click tracking are off (the privacy pages promise no tracking). The domain needs Brevo's DNS entries (brevo-code, DKIM, DMARC), added by the domain's admin. Privacy pages (section 7) name Brevo.
- Keep personal email addresses and secrets out of this folder and out of template examples.
