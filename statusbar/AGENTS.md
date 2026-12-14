# statusbar

- Keep status-line output compatible with the existing statusline command except for explicitly covered plugin behavior.
- `statusFields` in `src/mod/line/fields.ts` is the field-level source of the rendered line. Cover output changes with the corresponding line or git tests.
- Keep the hook logic and all `$` calls in `src/mod/register.ts`; helper modules remain `$`-free.
