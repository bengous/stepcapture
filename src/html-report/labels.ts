// The words of the report, in the popup's language, in one place: a new kind of step or of context fails to compile
// until it has its words here.
import type { ElementStepKind, Step } from "../export/session.ts";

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
      ? `Enregistré le ${day} à ${at}, enregistrement en cours.`
      : `Enregistré le ${day} à ${at}, en ${lasted}.`,
  masked: "Valeurs saisies masquées",
  maskedLong:
    "Ce que le testeur a tapé ou choisi dans une liste est remplacé par •••• dans ce rapport et couvert d'un cadre gris sur les captures, là où la page le répète aussi. Restent visibles, comme dans steps.md : le libellé d'une case cochée ou d'un bouton radio, ce que la page affichait avant la saisie (une valeur par défaut), et les autres cas que la documentation de Stepcapture liste sous « What stays visible ».",
  clear: "Valeurs telles que saisies, mots de passe masqués.",
  linked:
    "Les captures ne sont pas incluses dans ce fichier, trop lourdes : il les montre depuis les fichiers step-NN posés à côté de lui. Ouvrez-le depuis le dossier extrait du zip.",
  index: "Étapes",
  elapsed: "depuis le début",
  page: "Page",
  pageTitle: "Titre",
  frame: "Cadre",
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
