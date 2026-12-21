# derxvsc.github.io

## Zentrale
`/zentrale/` zeigt Nutzung und Gratis-Limits aller Apps (GitHub, Firebase, Gemini): https://derxvsc.github.io/zentrale/

Neue App anbinden: vor `</body>` einfügen
```html
<script src="/zentrale/zaehler.js" data-app="REPO-NAME-KLEIN" async></script>
```
und vor jedem KI-Aufruf `if (window.Zentrale) Zentrale.ki();`.
