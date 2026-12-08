---
bump: patch
---

- With **Masquer toutes les valeurs saisies**, a typed value is also masked where the page writes it in capitals with `ß` as `SS` or `ı` as `I` (`STRASSE`, `IŞIKLAR`), where it writes its hyphen as another dash, with spaces around it or not, and where it writes a Thai or Hindi word with its marks in the other order.
- A value whose letters without their accents are fewer than 4 (a Yoruba `ẹ̀ṣẹ̀`, a short vowelled Arabic word, accents typed alone) no longer masks those letters inside ordinary words of the page (`these`); it is masked where the page writes it with its accents.
- A value split across elements of the DOM block (a search match highlighted in it) is masked whole even when a shorter typed value sits in one of its pieces: the rest of it (`-Pierre Dupont` after `Jean`) no longer stays readable.
