// The words of the report, in the popup's language, in one place: a new kind of step or of context fails to compile
// until it has its words here.
import type { ElementStepKind, Step } from "../export/session.ts";
import type { Phase } from "./story.ts";

type Context = Extract<Step, { readonly target: object }>["target"]["context"][number];
type Basis = Extract<Step, { readonly target: object }>["target"]["xpaths"][number]["basis"];

/** What the tester did, as the verb at the head of a step; `check` is split by its outcome. */
export const ACTIONS: Readonly<Record<ElementStepKind | "navigate" | "uncheck", string>> = {
  navigate: "Ouvrir la page",
  click: "Cliquer",
  fill: "Saisir",
  select: "Choisir",
  check: "Cocher",
  uncheck: "Décocher",
  submit: "Envoyer",
  expect: "Vérifier",
};

/** Each kind of step as the key under the strip names it. */
export const KINDS: Readonly<Record<ElementStepKind | "navigate", string>> = {
  navigate: "Ouvrir une page",
  click: "Cliquer",
  fill: "Saisir",
  select: "Choisir",
  check: "Cocher ou décocher",
  submit: "Envoyer",
  expect: "Vérifier",
};

/** What each XPath candidate rests on, as the details list it. */
export const BASES: Readonly<Record<Basis, string>> = {
  "test-id": "identifiant de test",
  id: "id",
  name: "attribut name",
  label: "libellé",
  "aria-label": "aria-label",
  text: "texte",
  placeholder: "texte indicatif",
  attribute: "attribut",
  scoped: "dans un parent nommé",
  rank: "rang",
  path: "chemin",
};

/** The context's own word, before its name. */
export const CONTEXTS: Readonly<Record<Context["kind"], string>> = {
  dialog: "Dans le dialogue",
  form: "Dans le formulaire",
  group: "Dans le groupe",
  list: "Dans la liste",
  table: "Dans le tableau",
};

export const WORDS = {
  title: "Scénario",
  unnamed: "Scénario sans nom",
  steps: (count: number): string => (count === 1 ? "1 étape" : `${String(count)} étapes`),
  recorded: (day: string, at: string, lasted: string | null): string =>
    lasted === null
      ? `Testé le ${day} à ${at}, test en cours.`
      : `Testé le ${day} à ${at}, en ${lasted}.`,
  masked: "Valeurs saisies masquées",
  maskedLong:
    "Ce que le testeur a tapé ou choisi dans une liste est remplacé par •••• dans ce rapport et couvert d'un cadre gris sur les captures, là où la page le répète aussi. Restent visibles, comme dans steps.md : le libellé d'une case cochée ou d'un bouton radio, ce que la page affichait avant la saisie (une valeur par défaut), et les autres cas que la documentation de Stepcapture liste sous « What stays visible ».",
  clear: "Valeurs telles que saisies, mots de passe masqués.",
  linked:
    "Les captures ne sont pas incluses dans ce fichier, trop lourdes : il les montre depuis les fichiers step-NN posés à côté de lui. Ouvrez-le depuis le dossier extrait du zip.",
  index: "Étapes",
  elapsed: "depuis le début",
  page: "Page",
  pageTitle: "Titre de la page",
  frame: "Page intégrée",
  note: "Note du testeur",
  expected: "Attendu",
  observed: "Constaté",
  value: "Valeur",
  option: "Option",
  checked: "coché",
  unchecked: "décoché",
  visible: "visible",
  hidden: "masqué à l'écran",
  enabled: "activé",
  disabled: "désactivé",
  text: "texte",
  noShot: "Pas de capture",
  shotOf: (number: string): string => `Capture après l'étape ${number}`,
  zoomOut: "Fermer la capture",
  /** The switch that shows or hides the frame drawn over the screenshots as taken. */
  showFrames: "Montrer l'élément de chaque étape sur les captures",
  /** Under a screenshot, when the step's element is not framed on it, or framed though covered. */
  frameGone: "Pas de cadre : l'élément n'était plus à l'écran quand la capture a été prise.",
  frameUnplaced:
    "Pas de cadre : l'élément est dans un cadre de la page dont la place dans l'onglet est inconnue.",
  frameCovered:
    "Cadre en pointillé : l'élément était caché par un autre quand la capture a été prise.",
  details: "Pour automatiser",
  element: "Élément",
  role: "Rôle",
  tag: "Balise",
  name: "Nom",
  label: "Libellé",
  heading: "Sous le titre",
  openingTag: "Balise ouvrante",
  xpaths: "XPath candidats, comptés sur la page au moment de l'étape",
  xpath: "XPath",
  matches: "Trouve",
  basis: "Sur",
  block: (container: string): string => `HTML autour de l'élément, dans ${container}`,
  blockNote: "L'élément porte l'attribut data-stepcapture-target.",
  header: "en-tête",
  column: "colonne",
  row: "ligne",
  of: "sur",
  item: "élément",
  openedFrom: "ouverte depuis",
  footer: (version: string): string => `Rapport exporté par Stepcapture ${version}.`,
  data: "Les données de ce rapport sont celles de steps.json, incluses dans la page.",
} as const;

/** Each phase as the report writes it, and what it holds. */
export function phaseWords(phase: Phase): { readonly word: string; readonly hint: string } {
  switch (phase) {
    case "given":
      return {
        word: "Étant donné",
        hint: "le point de départ : la page ouverte, la connexion, les données prêtes",
      };
    case "when":
      return { word: "Quand", hint: "ce que fait le testeur" };
    default:
      return { word: "Alors", hint: "ce qu'on doit constater" };
  }
}

/** The words of the editing: the toolbar, the controls of a step and of a part, what the page says it did. */
export const EDIT = {
  toolbar: "Rapport",
  mode: "Mode",
  read: "Lire",
  edit: "Modifier",
  undo: "Annuler",
  redo: "Rétablir",
  splitByPage: "Découper par page",
  split: "Découper",
  export: "Exporter",
  exportMarkdown: "Markdown",
  exportMarkdownHint: "steps.md dans l'ordre et avec les titres de ce rapport",
  exportJson: "JSON",
  exportJsonHint: "steps.json avec les phases, les titres et les commentaires",
  exportPdf: "PDF",
  exportPdfHint: "la page telle qu'on la lit, par l'impression du navigateur",
  save: "Enregistrer",
  saveAs: "Enregistrer sous…",
  unsaved: "Modifications non enregistrées",
  savedAt: (when: string): string => `Fichier enregistré à ${when}`,
  saved: (name: string): string =>
    `Enregistré dans ${name}. Les prochains « Enregistrer » écrivent ce même fichier.`,
  downloaded: (name: string): string =>
    `${name} est dans les téléchargements. Ouvrez-le pour continuer à le modifier.`,
  linkedSave:
    "Les captures ne sont pas dans ce fichier : gardez le fichier enregistré dans le dossier des fichiers step-NN.",
  notSaved: (why: string): string => `Pas enregistré : ${why}`,
  exported: (name: string): string => `${name} est dans les téléchargements.`,
  scenarioName: "Nom du scénario",
  summary: "Ce que ce scénario vérifie, en une ou deux phrases…",
  phase: "Phase",
  guessed: "devinée",
  guessedHint: "deviné, à corriger si besoin",
  handle: "Glisser pour déplacer l'étape, ou Alt+↑ et Alt+↓",
  up: "Monter",
  down: "Descendre",
  remove: "Retirer",
  removeStep: "Retirer l'étape",
  removeSection: "Retirer ce titre de partie",
  renameHint: "Écrivez pour renommer l'étape ; vide, elle garde son titre d'origine.",
  stepTitle: "Titre de l'étape",
  wasTitle: (original: string): string => `à l'origine : ${original}`,
  comment: "Commentaire",
  commentHint: "Un commentaire sur cette étape : ce qu'on cherche, un doute, un ticket…",
  addSection: "＋ titre de partie ici",
  newSection: "Nouvelle partie",
  sectionTitle: "Titre de la partie",
  removed: (count: number): string => `Retirées (${String(count)})`,
  arrivedAt: "arrive sur",
  showShot: "voir la capture",
  markTools: "Annoter la capture",
  markArrow: "Flèche",
  markBox: "Cadre",
  markLabel: "Texte",
  markHide: "Masquer",
  markText: "Texte de l'annotation",
  newLabel: "Texte",
  unmark: "Retirer cette annotation",
  hiddenArea: (steps: number): string =>
    steps > 1 ? `Zone masquée · ${String(steps)} étapes` : "Zone masquée",
  hiddenOn: (steps: number): string =>
    steps > 1
      ? `Zone masquée sur ${String(steps)} étapes, celles qui montrent cette même capture. Les autres captures restent telles quelles.`
      : "Zone masquée sur cette étape seule : les autres captures restent telles quelles.",
  marksFull: "Cette capture a déjà 100 annotations : retirez-en une pour en ajouter.",
  hiddenFull: "Le rapport a déjà 100 zones masquées : enregistrez, puis masquez les suivantes.",
  noHide:
    "Masquer n'est pas proposé : les captures sont des fichiers à côté du rapport, que la page ne peut pas repeindre.",
  hiddenEverywhere: "Masquée sur chaque étape qui montre cette capture, même retirée",
  unhide: "Ne plus masquer cette zone",
  markHint: "Choisissez l'outil, puis tracez sur la capture ; Échap le repose.",
  markHideHint:
    "Masquer une zone : elle est peinte dans l'image du fichier enregistré, sur chaque étape qui montre cette image.",
  hideNote:
    "Une zone masquée l'est pour de bon une fois le fichier enregistré : l'image enregistrée la garde peinte, sans retour. D'ici là, ✕ ou Annuler la rendent.",
  stepRemoved: "Étape retirée : elle reste dans la liste des étapes, sous « Retirées ».",
  sectionRemoved: "Titre de partie retiré.",
  splitHint: "Met un titre de partie par page visitée, à la place des titres qu'il y a",
  splitDone: (replaced: number): string =>
    replaced === 0
      ? "Un titre par page visitée : renommez-les, ou retirez-en."
      : `Un titre par page visitée, à la place de ${replaced === 1 ? "votre titre de partie" : `vos ${String(replaced)} titres de partie`} : « Annuler » (Ctrl+Z) ${replaced === 1 ? "le" : "les"} rend.`,
  undone: (what: string): string => `Annulé : ${what}`,
  redone: (what: string): string => `Rétabli : ${what}`,
  page: (path: string): string => `Page ${path}`,
  /** The steps shown, and those the person set aside. */
  counted: (shown: number, removed: number): string =>
    `${WORDS.steps(shown)}${removed === 0 ? "" : `, ${String(removed)} retirée${removed > 1 ? "s" : ""}`}.`,
} as const;

/** What each change is called in "Annuler" and "Rétablir". */
export const CHANGES = {
  title: "renommer le scénario",
  summary: "le résumé",
  stepTitle: "renommer une étape",
  comment: "un commentaire",
  phase: "une phase",
  move: "déplacer",
  remove: "retirer",
  restore: "remettre une étape",
  section: "ajouter un titre de partie",
  sectionTitle: "renommer un titre de partie",
  split: "découper par page",
  mark: "annoter une capture",
  unmark: "retirer une annotation",
  hide: "masquer une zone",
  moveMark: "déplacer une annotation",
  unhide: "ne plus masquer une zone",
  markText: "le texte d'une annotation",
} as const;
