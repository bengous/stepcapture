---
bump: minor
---

- The settings page can choose a folder anywhere on disk for the export (**Dossier sur le disque**, **Choisir un dossier…**): the zip is written there, with no save dialog. The browser asks to let Stepcapture edit files in that folder, and gives that access back at each export, on the click of **Valider et exporter**. When the folder cannot be written (deleted, moved, disk full, access refused), the zip goes under Downloads as before, nothing is left in the folder, and the popup says why, in red. Element cards still go under Downloads. In Brave, the folder dialog needs `brave://flags/#file-system-access-api` enabled.

Not measured: Windows, Edge, Brave, a network drive or a synced folder (OneDrive) as the chosen folder.
