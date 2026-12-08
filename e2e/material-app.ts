// A page of the local application built as Angular Material renders it: the elements, roles, aria attributes and id
// patterns its components write (angular/components `src/material`: tabs, dialog, form field, select, radio, checkbox,
// menu, selection list, table), driven by a little script in place of Angular. Overlays go where the CDK puts them in the
// releases that keep a `.cdk-overlay-container` at the end of `body`; the "Statut" select shows the newer placement,
// the panel inserted after the select's trigger as a popover. The "Priorité" select is built as MUI builds its own.

const STYLE = `<style>
body { font: 15px/1.5 system-ui, sans-serif; margin: 0; background: #f4f6f8; color: #1d2733 }
header { background: #1f4e79; color: #fff; padding: 12px 24px; font-weight: 600 }
main { max-width: 720px; margin: 24px auto; display: grid; gap: 16px }
.card { background: #fff; border-radius: 8px; padding: 16px 20px; box-shadow: 0 1px 3px rgba(0,0,0,.12) }
.card h6 { font-size: 15px; margin: 0 0 12px }
button { font: inherit; padding: 6px 14px; border: 0; border-radius: 4px; background: #1f4e79; color: #fff; cursor: pointer }
input { font: inherit; padding: 4px 6px; border: 1px solid #b8c2cc; border-radius: 4px }
.mat-mdc-tab-labels { display: flex; gap: 4px; border-bottom: 1px solid #b8c2cc }
.mdc-tab { padding: 8px 16px; cursor: pointer } .mdc-tab[aria-selected="true"] { border-bottom: 2px solid #1f4e79 }
.attachments li { margin: 6px 0 }
.cdk-virtual-scroll-viewport { display: block; height: 110px; overflow: auto; border: 1px solid #b8c2cc; border-radius: 4px }
.mat-mdc-list-option { display: block; padding: 4px 10px; cursor: pointer }
mat-form-field { display: block; margin-bottom: 12px } .mdc-floating-label { display: block; font-size: 13px; color: #52606d }
.mat-mdc-select { display: inline-block; min-width: 200px; border-bottom: 1px solid #52606d; cursor: pointer; padding: 4px 0 }
.mat-mdc-select-arrow-wrapper { display: none }
mat-radio-button, mat-checkbox { display: inline-block; margin-right: 16px } .mdc-form-field { display: inline-flex; align-items: center; gap: 4px }
.mdc-radio, .mdc-checkbox { display: inline-block }
fieldset { border: 1px solid #b8c2cc; border-radius: 4px; margin: 12px 0 }
.cdk-overlay-container { position: fixed; inset: 0; pointer-events: none; z-index: 1000 }
.cdk-overlay-backdrop { position: absolute; inset: 0; pointer-events: auto }
.cdk-overlay-dark-backdrop { background: rgba(0,0,0,.32) }
.cdk-global-overlay-wrapper { position: absolute; inset: 0; display: flex; justify-content: center; align-items: center; pointer-events: none }
.cdk-overlay-connected-position-bounding-box { position: absolute; inset: 0; pointer-events: none }
.cdk-overlay-popover { position: fixed; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; background: none; overflow: visible }
.cdk-overlay-pane { position: absolute; pointer-events: auto } .cdk-global-overlay-wrapper > .cdk-overlay-pane { position: static }
.mat-mdc-dialog-surface { background: #fff; border-radius: 8px; padding: 20px 24px; min-width: 380px; box-shadow: 0 8px 24px rgba(0,0,0,.3) }
.mat-mdc-dialog-title { font-size: 18px; margin: 0 0 12px }
.mat-mdc-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px }
.mat-mdc-select-panel, .mat-mdc-menu-panel { background: #fff; border-radius: 4px; box-shadow: 0 4px 12px rgba(0,0,0,.25); padding: 4px 0; min-width: 200px }
.mat-mdc-option, .mat-mdc-menu-item { display: block; width: 100%; text-align: left; padding: 8px 16px; background: #fff; color: #1d2733; border-radius: 0; cursor: pointer }
.mat-mdc-option:hover, .mat-mdc-menu-item:hover { background: #e8eef4 }
.toast { background: #2b8a3e; color: #fff; padding: 12px 16px; border-radius: 6px }
</style>`;

const tab = (index: number, label: string, selected: boolean): string =>
  `<div role="tab" id="mat-tab-group-0-label-${String(index)}" class="mdc-tab mat-mdc-tab mat-focus-indicator${selected ? " mdc-tab--active" : ""}" tabindex="${selected ? "0" : "-1"}" aria-posinset="${String(index + 1)}" aria-setsize="3" aria-controls="mat-tab-group-0-content-${String(index)}" aria-selected="${String(selected)}" aria-disabled="false"><span class="mdc-tab__ripple"></span><span class="mdc-tab__content"><span class="mdc-tab__text-label">${label}</span></span></div>`;

// A selection list renders no aria-posinset: an application that virtualises one writes it on each option.
const COMMUNES = ["Bussigny", "Crissier", "Lausanne", "Lutry", "Morges"]
  .map(
    (name, offset) =>
      `<mat-list-option role="option" aria-selected="false" aria-disabled="false" tabindex="-1" aria-posinset="${String(40 + offset)}" aria-setsize="312" class="mat-mdc-list-item mat-mdc-list-option mdc-list-item"><span class="mdc-list-item__content"><span class="mat-mdc-list-item-unscoped-content">${name}</span></span></mat-list-option>`,
  )
  .join("");

const formField = (labelId: string, label: string, control: string, labelFor = ""): string =>
  `<mat-form-field class="mat-mdc-form-field"><div class="mat-mdc-text-field-wrapper mdc-text-field mdc-text-field--filled"><div class="mat-mdc-form-field-flex"><div class="mat-mdc-form-field-infix"><label matformfieldfloatinglabel id="${labelId}"${labelFor === "" ? "" : ` for="${labelFor}"`} class="mdc-floating-label mat-mdc-floating-label"><mat-label>${label}</mat-label></label>${control}</div></div></div></mat-form-field>`;

// Releases before the popover overlays label the trigger by the form field's label and by the element that shows the
// chosen option.
const select = (index: number, labelId: string): string =>
  `<mat-select role="combobox" aria-haspopup="listbox" id="mat-select-${String(index)}" class="mat-mdc-select" tabindex="0" aria-labelledby="${labelId} mat-select-value-${String(index)}" aria-expanded="false" aria-required="false" aria-disabled="false" aria-invalid="false"><div cdk-overlay-origin class="mat-mdc-select-trigger"><div class="mat-mdc-select-value" id="mat-select-value-${String(index)}"><span class="mat-mdc-select-placeholder mat-mdc-select-min-line">Choisir</span></div><div class="mat-mdc-select-arrow-wrapper"><div class="mat-mdc-select-arrow"></div></div></div></mat-select>`;

// In a table, with no form field around, the select is named by its own aria-label, and so is its panel.
const roleSelect = (index: number): string =>
  `<mat-select role="combobox" aria-haspopup="listbox" id="mat-select-${String(index)}" class="mat-mdc-select" tabindex="0" aria-label="Rôle" aria-expanded="false" aria-required="false" aria-disabled="false" aria-invalid="false"><div cdk-overlay-origin class="mat-mdc-select-trigger"><div class="mat-mdc-select-value" id="mat-select-value-${String(index)}"><span class="mat-mdc-select-placeholder mat-mdc-select-min-line">Choisir</span></div><div class="mat-mdc-select-arrow-wrapper"><div class="mat-mdc-select-arrow"></div></div></div></mat-select>`;

const PEOPLE = `<table mat-table role="table" class="mat-mdc-table mdc-data-table__table cdk-table"><thead role="rowgroup"><tr role="row" mat-header-row class="mat-mdc-header-row mdc-data-table__header-row cdk-header-row"><th role="columnheader" mat-header-cell class="mat-mdc-header-cell mdc-data-table__header-cell cdk-header-cell">Nom</th><th role="columnheader" mat-header-cell class="mat-mdc-header-cell mdc-data-table__header-cell cdk-header-cell">Rôle</th></tr></thead><tbody role="rowgroup" class="mdc-data-table__content">${[
  "Alice Favre",
  "Marc Rochat",
]
  .map(
    (name, offset) =>
      `<tr role="row" mat-row class="mat-mdc-row mdc-data-table__row cdk-row"><td role="cell" mat-cell class="mat-mdc-cell mdc-data-table__cell cdk-cell">${name}</td><td role="cell" mat-cell class="mat-mdc-cell mdc-data-table__cell cdk-cell">${roleSelect(2 + offset)}</td></tr>`,
  )
  .join("")}</tbody></table>`;

const radio = (index: number, value: string, label: string): string =>
  `<mat-radio-button id="mat-radio-${String(index)}" class="mat-mdc-radio-button mat-accent"><div mat-internal-form-field class="mdc-form-field"><div class="mdc-radio"><input type="radio" id="mat-radio-${String(index)}-input" class="mdc-radio__native-control" name="mat-radio-group-0" value="${value}" aria-invalid="false"></div><label class="mdc-label" for="mat-radio-${String(index)}-input">${label}</label></div></mat-radio-button>`;

const checkbox = (index: number, label: string): string =>
  `<mat-checkbox id="mat-mdc-checkbox-${String(index)}" class="mat-mdc-checkbox mat-accent"><div mat-internal-form-field class="mdc-form-field"><div class="mdc-checkbox"><input type="checkbox" class="mdc-checkbox__native-control" id="mat-mdc-checkbox-${String(index)}-input" tabindex="0"></div><label class="mdc-label" for="mat-mdc-checkbox-${String(index)}-input">${label}</label></div></mat-checkbox>`;

const dialog = (index: number, role: string, title: string, body: string): string =>
  `<mat-dialog-container tabindex="-1" class="mat-mdc-dialog-container mdc-dialog cdk-dialog-container" id="mat-mdc-dialog-${String(index)}" role="${role}" aria-modal="true"><div class="mat-mdc-dialog-inner-container mdc-dialog__container"><div class="mat-mdc-dialog-surface mdc-dialog__surface"><h2 mat-dialog-title class="mat-mdc-dialog-title mdc-dialog__title" id="mat-mdc-dialog-title-${String(index)}">${title}</h2>${body}</div></div></mat-dialog-container>`;

const CONFIRM = dialog(
  0,
  "alertdialog",
  "Supprimer la pièce jointe ?",
  `<mat-dialog-content class="mat-mdc-dialog-content mdc-dialog__content">La pièce sera retirée du dossier.</mat-dialog-content><mat-dialog-actions class="mat-mdc-dialog-actions mdc-dialog__actions"><button type="button" mat-button class="close">Annuler</button><button type="button" mat-flat-button class="confirm">Confirmer</button></mat-dialog-actions>`,
);

const CREATE = dialog(
  1,
  "dialog",
  "Nouveau dossier",
  `<form novalidate class="ng-untouched ng-pristine ng-valid"><mat-dialog-content class="mat-mdc-dialog-content mdc-dialog__content">${formField("mat-mdc-form-field-label-0", "Demandeur", `<input matinput id="mat-input-0" class="mat-mdc-input-element mat-mdc-form-field-input-control mdc-text-field__input" aria-required="false">`, "mat-input-0")}<span id="type-label">Type de dossier</span><mat-radio-group role="radiogroup" class="mat-mdc-radio-group" aria-labelledby="type-label">${radio(1, "ordinaire", "Ordinaire")}${radio(2, "urgent", "Urgent")}</mat-radio-group>${formField("mat-mdc-form-field-label-2", "Canton", select(0, "mat-mdc-form-field-label-2"))}<fieldset><legend>Pièces à joindre</legend>${checkbox(1, "Pièce d'identité")}${checkbox(2, "Attestation")}</fieldset></mat-dialog-content><mat-dialog-actions class="mat-mdc-dialog-actions mdc-dialog__actions"><button type="button" mat-button class="close">Annuler</button><button type="submit" mat-flat-button>Créer</button></mat-dialog-actions></form>`,
);

const options = (names: readonly string[], first: number): string =>
  names
    .map(
      (name, offset) =>
        `<mat-option role="option" id="mat-option-${String(first + offset)}" aria-selected="false" aria-disabled="false" class="mat-mdc-option mdc-list-item"><span class="mdc-list-item__primary-text">${name}</span></mat-option>`,
    )
    .join("");

const SCRIPT = `<script>
let overlayCount = 0;
function container() {
  let found = document.querySelector('.cdk-overlay-container');
  if (!found) { found = document.createElement('div'); found.className = 'cdk-overlay-container'; document.body.append(found); }
  return found;
}
function openDialog(html) {
  for (const child of document.body.children) { if (!child.classList.contains('cdk-overlay-container')) child.setAttribute('aria-hidden', 'true'); }
  const wrapper = document.createElement('div');
  wrapper.innerHTML = '<div class="cdk-overlay-backdrop cdk-overlay-dark-backdrop cdk-overlay-backdrop-showing"></div><div class="cdk-global-overlay-wrapper" dir="ltr"><div id="cdk-overlay-' + overlayCount++ + '" class="cdk-overlay-pane">' + html + '</div></div>';
  const parts = [...wrapper.children];
  container().append(...parts);
  const dialog = parts[1].querySelector('mat-dialog-container');
  // MatDialogTitle adds its id to the container's aria-labelledby a microtask after the dialog opens.
  queueMicrotask(() => dialog.setAttribute('aria-labelledby', dialog.querySelector('[mat-dialog-title]').id));
  const close = () => { parts.forEach((part) => part.remove()); for (const child of document.body.children) child.removeAttribute('aria-hidden'); };
  dialog.querySelectorAll('.close').forEach((button) => button.addEventListener('click', close));
  return { dialog, close };
}
function openConnected(trigger, panelHtml, host, onPick) {
  const box = trigger.getBoundingClientRect();
  const holder = document.createElement('div');
  holder.innerHTML = '<div class="cdk-overlay-backdrop cdk-overlay-transparent-backdrop cdk-overlay-backdrop-showing"></div><div id="cdk-overlay-' + overlayCount++ + '" class="cdk-overlay-pane" style="left:' + box.left + 'px;top:' + box.bottom + 'px">' + panelHtml + '</div>';
  const parts = [...holder.children];
  host.append(...parts);
  // As the CDK's flexible position does, the panel opens above its trigger when it has no room below.
  const height = parts[1].getBoundingClientRect().height;
  if (box.bottom + height > innerHeight) parts[1].style.top = Math.max(0, box.top - height) + 'px';
  const close = () => parts.forEach((part) => part.remove());
  parts[0].addEventListener('click', close);
  parts[1].addEventListener('click', (event) => { const item = event.target.closest('[role=option], [role=menuitem]'); if (item) { onPick(item); close(); } });
  return close;
}
function connectedBox() {
  const box = document.createElement('div');
  box.className = 'cdk-overlay-connected-position-bounding-box';
  box.dir = 'ltr';
  return box;
}
function wireSelect(trigger, panelHtml, place) {
  trigger.addEventListener('click', (event) => {
    if (trigger.getAttribute('aria-expanded') === 'true' || event.target.closest('[role=listbox]')) return;
    const panelId = trigger.id + '-panel';
    const host = place();
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', panelId);
    openConnected(trigger.querySelector('.mat-mdc-select-trigger'), panelHtml, host, (option) => {
      trigger.querySelector('.mat-mdc-select-value').innerHTML = '<span class="mat-mdc-select-value-text"><span class="mat-mdc-select-min-line">' + option.textContent.trim() + '</span></span>';
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-controls');
      trigger.removeAttribute('aria-activedescendant');
      if (host.matches('[popover]')) host.remove();
    });
    trigger.setAttribute('aria-activedescendant', document.getElementById(panelId).querySelector('[role=option]').id);
  });
}
document.querySelectorAll('[role=tab]').forEach((one) => one.addEventListener('click', () => {
  document.querySelectorAll('[role=tab]').forEach((other) => { other.setAttribute('aria-selected', String(other === one)); other.tabIndex = other === one ? 0 : -1; });
}));
document.querySelectorAll('.attachments .remove').forEach((button) => button.addEventListener('click', () => {
  const item = button.closest('li');
  const { dialog, close } = openDialog(${JSON.stringify(CONFIRM)});
  dialog.querySelector('.confirm').addEventListener('click', () => { item.remove(); close(); });
}));
document.querySelectorAll('mat-list-option').forEach((option) => option.addEventListener('click', () => option.setAttribute('aria-selected', 'true')));
const actions = document.querySelector('#actions');
actions.addEventListener('click', () => {
  actions.setAttribute('aria-expanded', 'true');
  actions.setAttribute('aria-controls', 'mat-menu-panel-0');
  const box = connectedBox();
  container().append(box);
  openConnected(actions, ${JSON.stringify(`<div id="mat-menu-panel-0" class="mat-mdc-menu-panel mat-mdc-elevation-specific" tabindex="-1" role="menu"><div class="mat-mdc-menu-content"><button mat-menu-item role="menuitem" class="mat-mdc-menu-item mat-focus-indicator" tabindex="0"><span class="mat-mdc-menu-item-text">Modifier</span><div class="mat-mdc-menu-ripple"></div></button><button mat-menu-item role="menuitem" class="mat-mdc-menu-item mat-focus-indicator" tabindex="0"><span class="mat-mdc-menu-item-text">Archiver</span><div class="mat-mdc-menu-ripple"></div></button></div></div>`)}, box, (item) => {
    document.querySelector('#state').textContent = item.textContent.trim();
    actions.setAttribute('aria-expanded', 'false');
    actions.removeAttribute('aria-controls');
    box.remove();
  });
});
document.querySelector('#new').addEventListener('click', () => {
  const { dialog, close } = openDialog(${JSON.stringify(CREATE)});
  wireSelect(dialog.querySelector('#mat-select-0'), ${JSON.stringify(`<div role="listbox" tabindex="-1" id="mat-select-0-panel" class="mat-mdc-select-panel mdc-menu-surface mdc-menu-surface--open" aria-multiselectable="false" aria-labelledby="mat-mdc-form-field-label-2">${options(["Genève", "Valais", "Fribourg"], 0)}</div>`)}, () => { const box = connectedBox(); container().append(box); return box; });
  dialog.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    close();
    document.querySelector('#state').textContent = 'Dossier créé';
  });
});
wireSelect(document.querySelector('#mat-select-1'), ${JSON.stringify(`<div role="listbox" tabindex="-1" id="mat-select-1-panel" class="mat-mdc-select-panel mdc-menu-surface mdc-menu-surface--open" aria-multiselectable="false" aria-labelledby="mat-mdc-form-field-label-4">${options(["Ouvert", "En attente", "Clos"], 3)}</div>`)}, () => {
  const host = connectedBox();
  host.classList.add('cdk-overlay-popover');
  host.setAttribute('popover', 'manual');
  document.querySelector('#mat-select-1 .mat-mdc-select-trigger').after(host);
  host.showPopover();
  return host;
});
document.querySelectorAll('.people mat-select').forEach((one) => wireSelect(one, ${JSON.stringify(`<div role="listbox" tabindex="-1" id="PANEL" class="mat-mdc-select-panel mdc-menu-surface mdc-menu-surface--open" aria-multiselectable="false" aria-label="Rôle">${options(["Gestionnaire", "Lecteur", "Juriste"], 6)}</div>`)}.replace('PANEL', one.id + '-panel'), () => { const box = connectedBox(); container().append(box); return box; }));
</script>`;

// A sign-in form as Angular renders it in a development build (Angular 19 and earlier by default, later ones with
// `provideNgReflectAttributes()`): each directive input bound on an element mirrored as `ng-reflect-<input>`, `ngModel`
// as `ng-reflect-model`, its value cut to 30 characters, on the field and on the host of a component that wraps a field,
// as a development build of an Angular Material form writes them. A button shows the password and another the PIN, as
// a Material sign-in form does by binding the field's type; radio buttons state their values; a remark is typed in an
// editable element. Once signed in, a dialog says the user name again, in its title and in a table.
export const SIGN_IN = `<!doctype html><html lang="fr"><head><title>Connexion</title>${STYLE}</head><body>
<header>Gestion des dossiers · Connexion</header>
<main><div class="card"><h6>Connexion</h6><form novalidate class="ng-untouched ng-pristine ng-valid">
  ${formField("mat-mdc-form-field-label-0", "Nom d'utilisateur", `<input matinput id="mat-input-0" name="username" ng-reflect-name="username" ng-reflect-model="" class="mat-mdc-input-element mat-mdc-form-field-input-control mdc-text-field__input">`, "mat-input-0")}
  ${formField("mat-mdc-form-field-label-1", "Mot de passe", `<input matinput id="mat-input-1" type="password" name="password" ng-reflect-name="password" ng-reflect-type="password" ng-reflect-model="" class="mat-mdc-input-element mat-mdc-form-field-input-control mdc-text-field__input">`, "mat-input-1")}
  <button type="button" mat-icon-button data-shows="#mat-input-1" aria-label="Afficher le mot de passe" aria-pressed="false">👁</button>
  <app-pin-field ng-reflect-name="pin" ng-reflect-model=""><input type="password" aria-label="Code PIN" class="pin"></app-pin-field>
  <button type="button" mat-icon-button data-shows=".pin" aria-label="Afficher le code PIN" aria-pressed="false">👁</button>
  <fieldset><legend>Profil</legend><label><input type="radio" name="profil" value="gestionnaire"> Gestionnaire</label> <label><input type="radio" name="profil" value="lecteur"> Lecteur</label></fieldset>
  <div class="actions"><div contenteditable="true" role="textbox" aria-label="Remarque" class="remark"></div>
  <button type="submit" mat-flat-button>Se connecter</button> <span id="state" role="status"></span></div>
</form></div></main>
<script>
const reflected = (value) => value.slice(0, 30);
for (const input of document.querySelectorAll('[ng-reflect-model] > input, input[ng-reflect-model]')) {
  const host = input.hasAttribute('ng-reflect-model') ? input : input.parentElement;
  input.addEventListener('input', () => host.setAttribute('ng-reflect-model', reflected(input.value)));
}
for (const button of document.querySelectorAll('[data-shows]')) {
  button.addEventListener('click', () => {
    const field = document.querySelector(button.dataset.shows);
    const type = field.type === 'password' ? 'text' : 'password';
    field.type = type;
    if (field.hasAttribute('ng-reflect-type')) {
      field.setAttribute('ng-reflect-type', type);
    }
    button.setAttribute('aria-pressed', String(type === 'text'));
  });
}
document.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  document.querySelector('#state').textContent = 'Connecté';
  const user = document.querySelector('#mat-input-0').value;
  const welcome = document.createElement('div');
  welcome.className = 'card';
  welcome.setAttribute('role', 'dialog');
  welcome.setAttribute('aria-labelledby', 'welcome-title');
  welcome.innerHTML = '<h2 id="welcome-title"></h2><table><tr><td>Utilisateur</td><td class="user"></td></tr></table><button type="button" class="ok">OK</button>';
  welcome.querySelector('h2').textContent = 'Bienvenue ' + user;
  welcome.querySelector('.user').textContent = user;
  welcome.querySelector('.ok').addEventListener('click', () => welcome.remove());
  document.querySelector('main').append(welcome);
});
</script>
</body></html>`;

// A select as MUI renders it (mui/material-ui `packages/mui-material/src/Select`): it opens on the press, and puts an
// invisible backdrop over the page before the release, so that the browser sends the click to `body`; its options say
// their value in `data-value`, and React writes the chosen one in the `value` of a hidden input.
const MUI_SELECT = `<div class="MuiFormControl-root"><label id="prio-label" class="MuiFormLabel-root MuiInputLabel-root">Priorité</label><div class="MuiInputBase-root"><div tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-labelledby="prio-label" id="prio" class="MuiSelect-select mat-mdc-select"><span class="notranslate" aria-hidden="true">\u200B</span></div><input aria-hidden="true" tabindex="-1" class="MuiSelect-nativeInput" value="" style="position:absolute;opacity:0;pointer-events:none;width:1px"></div></div>
<script>
document.querySelector('#prio').addEventListener('mousedown', (event) => {
  const trigger = event.currentTarget;
  const box = trigger.getBoundingClientRect();
  const menu = document.createElement('div');
  menu.setAttribute('role', 'presentation');
  menu.className = 'MuiPopover-root MuiMenu-root MuiModal-root';
  menu.innerHTML = '<div class="MuiBackdrop-root MuiBackdrop-invisible" aria-hidden="true" style="position:fixed;inset:0;z-index:1200"></div><div class="MuiPaper-root mat-mdc-select-panel" style="position:fixed;z-index:1300;left:' + box.left + 'px;top:' + (box.bottom + 160 < innerHeight ? box.bottom + 40 : Math.max(0, box.top - 160)) + 'px"><ul role="listbox" tabindex="-1" aria-labelledby="prio-label" id="prio-list"><li role="option" tabindex="-1" aria-selected="false" data-value="basse" class="MuiMenuItem-root mat-mdc-option">Basse</li><li role="option" tabindex="-1" aria-selected="false" data-value="haute" class="MuiMenuItem-root mat-mdc-option">Haute</li><li role="option" tabindex="-1" aria-selected="false" data-value="urgente" class="MuiMenuItem-root mat-mdc-option">Urgente</li></ul></div>';
  document.body.append(menu);
  trigger.setAttribute('aria-expanded', 'true');
  trigger.setAttribute('aria-controls', 'prio-list');
  const close = () => { menu.remove(); trigger.setAttribute('aria-expanded', 'false'); trigger.removeAttribute('aria-controls'); };
  menu.querySelector('.MuiBackdrop-root').addEventListener('click', close);
  menu.querySelector('ul').addEventListener('click', (picked) => {
    const option = picked.target.closest('[role=option]');
    trigger.querySelector('span').textContent = option.textContent;
    trigger.parentElement.querySelector('input').setAttribute('value', option.dataset.value);
    close();
  });
});
</script>`;

export const DOSSIER = `<!doctype html><html lang="fr"><head><title>Dossier</title>${STYLE}</head><body>
<header>Gestion des dossiers · Dossier 2024-118</header>
<main>
  <div class="card"><mat-tab-group class="mat-mdc-tab-group mat-primary"><mat-tab-header class="mat-mdc-tab-header"><div class="mat-mdc-tab-label-container"><div class="mat-mdc-tab-list" role="tablist" aria-label="Dossier"><div class="mat-mdc-tab-labels">${tab(0, "Résumé", true)}${tab(1, "Pièces", false)}${tab(2, "Historique", false)}</div></div></div></mat-tab-header>
  <div class="mat-mdc-tab-body-wrapper"><mat-tab-body role="tabpanel" id="mat-tab-group-0-content-0" aria-labelledby="mat-tab-group-0-label-0" class="mat-mdc-tab-body mat-mdc-tab-body-active"><p>Demande de permis déposée le 2 décembre.</p></mat-tab-body></div></mat-tab-group></div>
  <div class="card"><h6 id="pj-title">Pièces jointes</h6><ul class="attachments" aria-labelledby="pj-title">
    <li>passeport.pdf <button type="button" class="remove">Supprimer</button></li>
    <li>contrat.pdf <input aria-label="Commentaire" class="comment"> <button type="button" class="remove">Supprimer</button></li>
    <li>attestation.pdf <button type="button" class="remove">Supprimer</button></li>
  </ul></div>
  <div class="card"><h6>Commune de domicile</h6><cdk-virtual-scroll-viewport class="cdk-virtual-scroll-viewport"><div class="cdk-virtual-scroll-content-wrapper"><mat-selection-list role="listbox" aria-label="Communes" aria-multiselectable="false" aria-disabled="false" class="mat-mdc-selection-list mat-mdc-list-base mdc-list">${COMMUNES}</mat-selection-list></div></cdk-virtual-scroll-viewport></div>
  <div class="card"><h6>Suivi</h6>${formField("mat-mdc-form-field-label-4", "Statut", select(1, "mat-mdc-form-field-label-4"))}
    <button type="button" id="actions" class="mat-mdc-menu-trigger mdc-button" aria-haspopup="menu" aria-expanded="false">Actions</button>
    <button type="button" id="new">Nouveau dossier</button> <span id="state" role="status"></span></div>
  <div class="card people"><h6>Intervenants</h6>${PEOPLE}</div>
  <div class="card"><h6>Priorité</h6>${MUI_SELECT}</div>
</main>
${SCRIPT}
</body></html>`;
