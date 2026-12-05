/**
 * RulesSection — Rule CRUD with immediate storage writes.
 *
 * Add form at top, rule list below. Each action
 * (add/delete/toggle/edit) writes to HostStorage directly.
 * State listener auto-refreshes the list.
 */

import State from '../State';
import ContextualIdentity, {NO_CONTAINER} from '../ContextualIdentity';
import HostStorage from '../Storage/HostStorage';
import {
  isValidPattern,
  normalizePatternInput,
  parseRulesCsv,
  serializeRulesToCsv,
} from '../core/index.js';
import {qs, ce, focusSoon} from '../utils';
import {showToast} from './toast';
import {buildIcon} from './components/uiIcon';
import {primaryButton, iconButton, switchButton} from './components/button';
import {settingRow, subhead} from './components/field';
import {searchBar} from './components/searchBar';
import {containerPill} from './components/pill';
import {confirmDialog} from './components/confirmDialog';
import {
  comboField,
  readComboValue,
  setComboDisabled,
  setComboValue,
} from './components/comboField';

function errorMessage(err) {
  return err?.message || String(err);
}

class RulesSection {
  constructor() {
    this.container = qs('#rules-content');
    this.rules = {};
    this.identities = [];
    this.editingHost = null;
    this.searchText = '';
    this.mode = 'list';
    this.selectedIdentity = null;
    this.activeHost = '';

    State.addListener(this.update.bind(this));
  }

  update(state, changedKey) {
    const shouldRender = this.mode === 'list'
      || (this.mode === 'edit' && this.editingHost && !state.urlMaps?.[this.editingHost]);
    if (changedKey === 'urlMaps') { this.rules = state.urlMaps; if (shouldRender) this.render(); }
    else if (changedKey === 'identities') { this.identities = state.identities; if (shouldRender) this.render(); }
    else if (changedKey === 'selectedIdentity') { this.selectedIdentity = state.selectedIdentity; if (shouldRender) this.render(); }
    else if (changedKey === 'activeHost') { this.activeHost = state.activeHost || ''; if (shouldRender) this.render(); }
    else if (!changedKey) {
      this.rules = state.urlMaps || {};
      this.identities = state.identities || [];
      this.selectedIdentity = state.selectedIdentity || null;
      this.activeHost = state.activeHost || '';
      if (shouldRender) this.render();
    }
  }

  onShow() {
    this.render();
  }

  render() {
    if (!this.container) return;
    this.container.textContent = '';

    if (this.mode === 'edit' && (!this.editingHost || !this.rules[this.editingHost])) {
      this.editingHost = null;
      this.mode = 'list';
    }

    this.container.appendChild(this.buildMainPage());
    this.container.appendChild(this.buildAddPage());
    this.container.appendChild(this.buildEditPage());
    this.container.appendChild(this.buildImportPage());
  }

  buildMainPage() {
    const page = ce('div');
    page.className = 'rules-main subpage';
    page.id = 'rules-main';
    if (this.mode === 'list') page.classList.add('active');
    page.append(this.buildTools(), this.buildRuleList(), this.buildTransferActions());
    return page;
  }

  buildTools() {
    const wrap = ce('div');
    wrap.className = 'rule-tools';

    const {label: search} = searchBar({
      labelClass: 'search rules-search', inputId: 'rules-search', inputClass: 'rules-search-input',
      placeholder: 'rules...', value: this.searchText,
      onInput: (e) => { this.searchText = e.target.value; this.renderRuleListOnly(); },
    });

    const focusAdd = primaryButton({
      icon: 'plus', text: 'Add rule', className: 'btn local-action rules-focus-add-btn',
      title: 'Add rule', ariaLabel: 'Add rule', dataAction: 'focus-add-rule',
    });
    focusAdd.id = 'focus-add';
    focusAdd.addEventListener('click', () => {
      this.mode = 'add';
      this.render();
      focusSoon('.rules-host-input');
    });

    wrap.append(search, focusAdd);
    return wrap;
  }

  // --- Shared Rule Form Page (Add / Edit) ---

  buildRuleFormPage({
    pageClass,
    pageId,
    active,
    titleText,
    description,
    backAction,
    formClass,
    containerValue,
    containerInputId,
    hostValue,
    hostClass,
    hostId,
    hostPlaceholder = '',
    submitText,
    submitClass,
    submitAction,
    onSubmit,
    onCancel,
  }) {
    const page = ce('div');
    page.className = pageClass;
    page.id = pageId;
    if (active) page.classList.add('active');

    const head = this.buildSubhead(titleText, description, backAction);

    const form = ce('div');
    form.className = formClass;

    const containerInput = this.buildContainerCombo(containerValue, containerInputId);

    const hostInput = this.buildRulePatternTextarea({
      className: hostClass,
      placeholder: hostPlaceholder,
      value: hostValue,
    });
    hostInput.id = hostId;

    const submitBtn = primaryButton({
      icon: 'check', text: submitText, className: submitClass,
      title: submitText, ariaLabel: submitText, dataAction: submitAction, disabled: true,
    });

    const validate = () => {
      const host = normalizePatternInput(hostInput.value);
      const name = readComboValue(containerInput);
      submitBtn.disabled = !host || !name || !isValidPattern(host);
    };

    hostInput.addEventListener('input', validate);
    containerInput.addEventListener('input', validate);
    validate();

    submitBtn.addEventListener('click', () => onSubmit(hostInput, containerInput));

    hostInput.addEventListener('keydown', (e) => {
      if (this.isSubmitKey(e) && !submitBtn.disabled) {
        e.preventDefault();
        onSubmit(hostInput, containerInput);
      } else if (e.key === 'Escape') {
        onCancel();
      }
    });
    containerInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !submitBtn.disabled) onSubmit(hostInput, containerInput);
    });

    form.append(
      this.buildPageField('containers', 'Container', 'Rule target container', containerInput),
      this.buildPageField('edit', 'Host pattern', 'Use semicolons for multiple match strings', hostInput),
    );

    page.append(head, form, submitBtn);
    return page;
  }

  buildAddPage() {
    return this.buildRuleFormPage({
      pageClass: 'rules-add-page subpage',
      pageId: 'add-rule-page',
      active: this.mode === 'add',
      titleText: 'Add rule',
      description: 'Create a host rule',
      backAction: 'back-to-rules',
      formClass: 'settings-group rules-add-form rules-add-group',
      containerValue: '',
      containerInputId: 'new-container',
      hostValue: this.activeHost || '',
      hostClass: 'field rules-host-input',
      hostId: 'new-host',
      hostPlaceholder: 'Host patterns (e.g. @youtube; *.yahoo)',
      submitText: 'Add rule',
      submitClass: 'primary-action rules-add-btn',
      submitAction: 'add-rule',
      onSubmit: (hostInput, containerInput) => this.handleAdd(hostInput, containerInput),
      onCancel: () => {
        this.mode = 'list';
        this.render();
      },
    });
  }

  buildEditPage() {
    const host = this.editingHost;
    const rule = this.rules[host];
    if (!host || !rule) {
      const page = ce('div');
      page.className = 'rules-edit-page subpage';
      page.id = 'edit-rule-page';
      if (this.mode === 'edit') page.classList.add('active');
      return page;
    }

    return this.buildRuleFormPage({
      pageClass: 'rules-edit-page subpage',
      pageId: 'edit-rule-page',
      active: this.mode === 'edit',
      titleText: 'Edit rule',
      description: host,
      backAction: 'back-from-rule-edit',
      formClass: 'settings-group rules-edit-form rules-add-group',
      containerValue: this.containerNameForRule(rule),
      containerInputId: 'edit-rule-container',
      hostValue: host,
      hostClass: 'field rule-host-edit',
      hostId: 'edit-rule-host',
      submitText: 'Save rule',
      submitClass: 'primary-action rules-add-btn rules-save-btn',
      submitAction: 'save-rule-edit',
      onSubmit: (hostInput, containerInput) => this.handleEditRule(host, rule, hostInput.value, containerInput),
      onCancel: () => {
        this.editingHost = null;
        this.mode = 'list';
        this.render();
      },
    });
  }

  buildSubhead(titleText, description, backAction) {
    const {head, back} = subhead({titleText, description, backId: backAction, backAriaLabel: 'Back to rules'});
    back.addEventListener('click', () => {
      this.mode = 'list';
      this.render();
    });
    return head;
  }

  buildPageField(iconName, titleText, description, control) {
    const row = settingRow({
      icon: iconName, titleText, description, control,
      rowClass: 'setting-row rules-page-field',
      titleClass: 'field-title title',
      subClass: 'field-description sub',
    });
    if (control.classList?.contains('rule-pattern-textarea')) row.classList.add('textarea-row');
    return row;
  }

  buildRulePatternTextarea({ className, placeholder = '', value = '' }) {
    const textarea = ce('textarea');
    textarea.className = `${className} rule-pattern-textarea`;
    textarea.placeholder = placeholder;
    textarea.autocomplete = 'off';
    textarea.spellcheck = false;
    textarea.rows = 2;
    textarea.value = value;
    return textarea;
  }

  isSubmitKey(event) {
    return event.key === 'Enter' && (event.ctrlKey || event.metaKey);
  }

  resolveContainerForAdd(containerName) {
    const identity = this.identities.find(i => i.name === containerName);
    if (identity) return Promise.resolve(identity);
    return ContextualIdentity.create(containerName, {lifetime: 'forever'});
  }

  handleAdd(hostInput, containerInput) {
    const host = normalizePatternInput(hostInput.value);
    const containerName = readComboValue(containerInput);

    if (!host || !isValidPattern(host)) { showToast('Enter a valid host pattern'); return; }
    if (!containerName) { showToast('Enter a container name'); return; }
    if (this.rules[host]) { showToast(`Rule for "${host}" already exists`); return; }

    hostInput.disabled = true;
    setComboDisabled(containerInput, true);

    this.resolveContainerForAdd(containerName).then((identity) => HostStorage.set({
      host,
      cookieStoreId: identity?.cookieStoreId || '',
      containerName: identity?.name || containerName,
      enabled: true,
    }).then(() => identity)).then((identity) => {
      const resolvedName = identity?.name || containerName;
      hostInput.value = '';
      setComboValue(containerInput, '');
      hostInput.disabled = false;
      setComboDisabled(containerInput, false);
      this.mode = 'list';
      this.render();
      console.info('containTAB: rule added:', host, '→', resolvedName);
    }).catch(err => {
      hostInput.disabled = false;
      setComboDisabled(containerInput, false);
      showToast(`Failed to add rule: ${err}`);
    });
  }

  // --- Container Select / Combo ---

  buildContainerSelect(selectedId) {
    const select = ce('select');
    select.className = 'rules-container-select';

    const emptyOpt = ce('option');
    emptyOpt.value = '';
    emptyOpt.textContent = '-- container --';
    select.appendChild(emptyOpt);

    this.identities.forEach(identity => {
      const opt = ce('option');
      opt.value = identity.cookieStoreId;
      opt.textContent = identity.name;
      if (identity.cookieStoreId === selectedId) opt.selected = true;
      select.appendChild(opt);
    });

    return select;
  }

  buildContainerCombo(value = '', inputId = '') {
    return comboField({
      value,
      inputId,
      getItems: () => this.collectContainerNames(),
      buildItemIcon: (name) => this.buildContainerIcon(name),
    });
  }

  collectContainerNames() {
    const names = new Set();
    this.identities.forEach((identity) => {
      const name = (identity?.name || '').trim();
      if (name) names.add(name);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }

  containerNameForRule(rule) {
    return this.identityNameForRule(rule)
      || rule.containerName
      || '';
  }

  identityNameForRule(rule) {
    if (!rule?.cookieStoreId) return '';
    return this.identities.find(i => i.cookieStoreId === rule.cookieStoreId)?.name || '';
  }

  // --- Rule List ---

  buildRuleList() {
    const list = ce('div');
    list.className = 'rules-list';
    list.id = 'rules-list';

    const entries = this.filteredRuleEntries();
    entries.forEach(([host, rule]) => {
      const row = this.buildRuleRow(host, rule);
      list.appendChild(row);
    });

    const empty = ce('div');
    empty.className = 'rules-empty';
    empty.id = 'rules-empty';
    empty.textContent = 'No rules match.';
    empty.hidden = entries.length > 0;
    empty.setAttribute('aria-hidden', entries.length > 0 ? 'true' : 'false');
    list.appendChild(empty);

    return list;
  }

  sortedRuleEntries() {
    return Object.entries(this.rules)
      .sort(([hostA, ruleA], [hostB, ruleB]) => {
        const nameA = this.containerNameForRule(ruleA).toLowerCase();
        const nameB = this.containerNameForRule(ruleB).toLowerCase();
        if (nameA !== nameB) return nameA.localeCompare(nameB);
        return hostA.localeCompare(hostB);
      });
  }

  filteredRuleEntries() {
    const needle = this.searchText.trim().toLowerCase();
    const entries = this.sortedRuleEntries();
    if (!needle) return entries;
    return entries.filter(([host, rule]) => this.ruleSearchText(host, rule).includes(needle));
  }

  ruleSearchText(host, rule) {
    return [
      host,
      this.containerNameForRule(rule),
    ].filter(Boolean).join(' ').toLowerCase();
  }

  renderRuleListOnly() {
    const current = this.container.querySelector('.rules-list');
    if (current) current.replaceWith(this.buildRuleList());
  }

  buildRuleRow(host, rule) {
    const row = ce('div');
    row.className = 'rule-row';
    row.dataset.search = this.ruleSearchText(host, rule);
    if (rule.enabled === false) row.classList.add('disabled', 'rule-disabled');

    // Host label (click to edit)
    const hostEl = ce('div');
    hostEl.className = 'rule-host rule-pattern';

    hostEl.textContent = host;
    hostEl.addEventListener('click', () => {
      this.editingHost = host;
      this.mode = 'edit';
      this.render();
      focusSoon('.rule-host-edit');
    });

    // Container badge (click to change)
    const identity = this.identities.find(i => i.cookieStoreId === rule.cookieStoreId);
    const {pill: badge} = containerPill({
      uiIcon: identity?.uiIcon || this.iconForContainer(identity?.name) || 'containers',
      labelText: identity?.name || rule.containerName || rule.cookieStoreId || 'Unbound',
      pillClass: 'rule-container-badge container-pill',
      iconClass: 'rule-mini-icon',
      labelClass: 'container-pill-label',
    });
    badge.title = 'Click to change container';
    badge.addEventListener('click', () => {
      const select = this.buildContainerSelect(rule.cookieStoreId);
      select.className = 'rule-container-inline-select';
      select.addEventListener('change', () => {
        const newId = select.value;
        if (newId && newId !== rule.cookieStoreId) {
          const newIdentity = this.identities.find(i => i.cookieStoreId === newId);
          HostStorage.set({
            ...rule,
            host,
            cookieStoreId: newId,
            containerName: newIdentity ? newIdentity.name : '',
          });
        }
        this.render();
      });
      select.addEventListener('blur', () => this.render());
      badge.replaceWith(select);
      select.focus();
    });

    // Enable toggle
    const toggle = switchButton({
      on: rule.enabled !== false,
      className: 'rule-toggle settings-switch',
      dataSwitch: true,
      title: rule.enabled !== false ? 'Enabled' : 'Disabled',
      ariaLabel: `Toggle ${host}`,
    });
    toggle.addEventListener('click', () => {
      const next = !toggle.classList.contains('on');
      toggle.classList.toggle('on', next);
      toggle.setAttribute('aria-pressed', String(next));
      this.handleToggle(host, rule, next);
    });

    // Delete button
    const delBtn = this.buildSmallButton('trash', 'Delete rule');
    delBtn.classList.add('delete');
    delBtn.dataset.deleteRule = host;
    delBtn.addEventListener('click', () => {
      this.handleDelete(host);
    });

    const actions = ce('div');
    actions.className = 'rule-actions';
    const editBtn = this.buildSmallButton('edit', 'Edit rule');
    editBtn.dataset.editRule = host;
    editBtn.addEventListener('click', () => {
      this.editingHost = host;
      this.mode = 'edit';
      this.render();
      focusSoon('.rule-host-edit');
    });
    actions.append(editBtn, delBtn, toggle);

    row.append(badge, hostEl, actions);
    return row;
  }

  buildContainerIcon(identity) {
    const icon = ce('span');
    icon.className = 'rule-mini-icon';
    const iconId = typeof identity === 'string'
      ? this.iconForContainer(identity)
      : identity?.uiIcon || this.iconForContainer(identity?.name) || 'containers';
    icon.appendChild(buildIcon(iconId));
    return icon;
  }

  iconForContainer(name) {
    const identity = this.identities.find((item) => item.name === name);
    return identity?.uiIcon || 'containers';
  }

  buildSmallButton(iconName, label) {
    return iconButton({icon: iconName, label, className: 'small-btn'});
  }

  // --- Handlers ---

  handleToggle(host, rule, enabled) {
    HostStorage.set({
      ...rule,
      host,
      enabled,
    }).then(() => {
      console.info('containTAB: rule toggled:', host, enabled);
    });
  }

  handleDelete(host) {
    confirmDialog(`Delete rule "${host}"?`, () => {
      HostStorage.remove(host).then(() => {
        console.info('containTAB: rule deleted:', host);
      }).catch(err => {
        showToast(`Failed to delete rule: ${err}`);
      });
    });
  }

  handleEditRule(oldHost, rule, newHostInput, containerInput) {
    const newHost = normalizePatternInput(newHostInput);
    const containerName = typeof containerInput === 'string'
      ? containerInput.trim()
      : readComboValue(containerInput);

    if (!newHost || !isValidPattern(newHost)) {
      showToast(`Invalid host pattern "${newHostInput}"`);
      this.render();
      return;
    }

    if (!containerName) {
      showToast('Enter a container name');
      this.render();
      return;
    }

    if (newHost !== oldHost && this.rules[newHost]) {
      showToast(`Rule for "${newHost}" already exists`);
      this.render();
      return;
    }

    this.resolveContainerForAdd(containerName).then((identity) => {
      const nextRule = {
        ...rule,
        host: newHost,
        cookieStoreId: identity?.cookieStoreId || '',
        containerName: identity?.name || containerName,
      };
      return HostStorage.set(nextRule);
    }).then(() => {
      if (newHost !== oldHost) {
        return HostStorage.remove(oldHost);
      }
      return null;
    }).then(() => {
      this.editingHost = null;
      this.mode = 'list';
      this.render();
      console.info('containTAB: rule edited:', oldHost, '→', newHost);
    }).catch(err => {
      showToast(`Failed to edit rule: ${err}`);
      this.render();
    });
  }

  // --- Bulk Actions ---

  buildTransferActions() {
    const hosts = Object.keys(this.rules);
    const wrap = ce('div');
    wrap.className = 'rules-transfer-owner-actions';
    wrap.hidden = true;

    const exportBtn = ce('button');
    exportBtn.className = 'rules-transfer-owner-btn';
    exportBtn.textContent = 'Export';
    exportBtn.dataset.action = 'export-rules';
    exportBtn.disabled = hosts.length === 0;
    exportBtn.title = hosts.length === 0 ? 'No rules to export' : 'Export rules';
    exportBtn.addEventListener('click', () => this.handleExport());

    const importBtn = ce('button');
    importBtn.className = 'rules-transfer-owner-btn';
    importBtn.textContent = 'Import';
    importBtn.dataset.action = 'import-rules';
    importBtn.addEventListener('click', () => this.handleImport());

    wrap.appendChild(exportBtn);
    wrap.appendChild(importBtn);
    return wrap;
  }

  handleExport() {
    const csv = serializeRulesToCsv(this.rules, this.identities);
    const blob = new Blob([csv], {type: 'text/csv'});
    const url = URL.createObjectURL(blob);
    const a = ce('a');
    a.href = url;
    a.download = 'containTAB-rules.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Rules exported');
  }

  handleImport() {
    this.mode = 'import';
    this.render();
    focusSoon('.rules-import-textarea');
  }

  buildImportPage() {
    const page = ce('div');
    page.className = 'rules-import-page subpage';
    page.id = 'import-rules-page';
    if (this.mode === 'import') page.classList.add('active');

    const head = this.buildSubhead('Import rules', 'Paste exported CSV rows', 'back-from-rule-import');

    const textarea = ce('textarea');
    textarea.className = 'field rules-import-textarea rule-pattern-textarea';
    textarea.id = 'rules-import-textarea';
    textarea.rows = 14;
    textarea.spellcheck = false;
    textarea.placeholder = [
      'host,containerName,enabled',
      'example.com,Work,true',
      'legacy.example,Work',
    ].join('\n');

    const error = ce('div');
    error.className = 'rules-import-error';
    error.setAttribute('role', 'alert');
    error.setAttribute('aria-live', 'polite');

    const importBtn = primaryButton({
      icon: 'check', text: 'Import rules', className: 'primary-action rules-import-btn',
      title: 'Import rules', ariaLabel: 'Import rules', dataAction: 'confirm-rule-import', disabled: true,
    });

    const setError = (message = '') => {
      error.textContent = message;
      error.classList.toggle('active', !!message);
    };
    const validate = () => {
      importBtn.disabled = !textarea.value.trim();
      if (textarea.value.trim()) setError('');
    };

    textarea.addEventListener('input', validate);
    textarea.addEventListener('keydown', (e) => {
      if (this.isSubmitKey(e) && !importBtn.disabled) {
        e.preventDefault();
        importBtn.click();
      } else if (e.key === 'Escape') {
        this.mode = 'list';
        this.render();
      }
    });

    importBtn.addEventListener('click', async () => {
      const text = textarea.value.trim();
      if (!text) {
        setError('Paste CSV rule rows');
        return;
      }
      importBtn.disabled = true;
      try {
        const imported = await this.importRulesFromText(text);
        this.mode = 'list';
        this.render();
        showToast(imported === 1 ? 'Imported 1 rule' : `Imported ${imported} rules`);
      } catch (err) {
        const message = `Import failed: ${errorMessage(err)}`;
        setError(message);
        showToast(message);
        importBtn.disabled = false;
      }
    });

    const panel = ce('div');
    panel.className = 'settings-group rules-import-form';
    const field = ce('label');
    field.className = 'rules-import-field';
    const label = ce('span');
    label.className = 'title';
    label.textContent = 'Rows';
    field.append(label, textarea);
    panel.append(
      field,
      error,
    );

    page.append(head, panel, importBtn);
    return page;
  }

  async importRulesFromText(text) {
    const records = parseRulesCsv(text, {
      identities: this.identities,
      noContainerName: NO_CONTAINER.name,
      noContainerId: NO_CONTAINER.cookieStoreId,
    });

    for (const record of records) {
      await HostStorage.set(record);
    }

    return records.length;
  }
}

export default new RulesSection();
