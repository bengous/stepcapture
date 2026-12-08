---
bump: patch
---

- With **Masquer toutes les valeurs saisies**, the heading and the name of the group an option chosen sits in (a first letter, a country, a category in a grouped list) are masked too: they no longer scope its XPath candidates, stand in its DOM block, name the heading the step is under or appear in its context.
- A panel that labels a whole list of options is no longer masked whole once an option in it is chosen: the next click in it keeps its name and its `id`.
- What labels a chosen option outside its list no longer scopes one of its XPath candidates.
- A typed value the page writes into a class with a zero-width no-break space (U+FEFF) inside it is masked even after an option was chosen.
