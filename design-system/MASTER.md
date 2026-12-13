# ARCHIVE — Design system

Direction from UI/UX Pro Max: Minimalism / Swiss style, banking palette (navy + gold).
Tokens live in `src/index.css` (`:root`, `.dark`, `@theme inline`); components in `src/ui/`.

## Color
| Role | Light | Dark |
|---|---|---|
| Brand (navy) | `#101D2C` | gold `#D4BB88` on navy |
| Brand 2 | `#1C3549` | — |
| Accent (muted gold) | `#D4BB88` | `#D4BB88` |
| Background (ivory) | `#F8F7F4` | deep navy |
| Paid | green | green |
| Partial | orange | orange |
| Overdue | red | red |

Status is never shown by color alone: every badge carries its label.

## Type
IBM Plex Sans Arabic (Arabic UI) + Inter (Latin, digits), bundled locally.
Amounts use tabular figures (`.num`), Latin digits by default (Arabic-Indic optional).

## Layout
Mobile first, max width 768px, bottom navigation (Home, Invoices, centre Add, Companies, More).
RTL for Arabic, LTR for French; direction-aware icons. No nested cards.
Touch targets 44px (36px `dense` only in tight toolbars). Respects `prefers-reduced-motion`.
