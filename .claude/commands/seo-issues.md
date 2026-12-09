---
description: Maak GitHub Issues van de SEO-taken voor één fase
argument-hint: <fase, bijv. 1>
---

Maak GitHub Issues voor fase $ARGUMENTS.

1. Lees `docs/seo/taken-claude-code.md` en `docs/seo/taken-handmatig.md`.
2. Kijk met `gh issue list --label seo --state all` welke issues al bestaan, zodat je geen dubbele maakt.
3. Laat eerst de lijst zien die je wilt aanmaken (titel en label) en wacht op akkoord.
4. Maak per taak van fase $ARGUMENTS één issue met `gh issue create`:
   - titel: `<taak-id> <naam van de taak>`
   - body: de tekst van de taak, inclusief "Klaar als" en "Wacht op"
   - labels: `seo`, `fase-$ARGUMENTS`, en `claude-code` of `handmatig`
5. Maak labels aan die nog niet bestaan.
6. Geef aan het eind de lijst met issue-nummers.
