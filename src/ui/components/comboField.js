/**
 * ComboField — reusable filterable combobox component for the popup UI.
 *
 * Owns open/close state, keyboard navigation (ArrowDown/ArrowUp/Enter/Escape),
 * outside-click dismissal, and live substring filtering on input.
 */

import {ce} from '../../utils';
import {buildIcon} from './uiIcon';

let outsideClickBound = false;

export function closeComboMenus(except = null) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('.combo-field.open').forEach((wrap) => {
    if (wrap === except) return;
    wrap.classList.remove('open');
    wrap.querySelector('.combo-menu')?.remove();
    wrap.removeAttribute('aria-activedescendant');
    delete wrap.dataset.activeIndex;
  });
}

function bindOutsideClickOnce() {
  if (outsideClickBound || typeof document === 'undefined') return;
  outsideClickBound = true;
  document.addEventListener('click', (event) => {
    if (!event.target?.closest?.('.combo-field.open')) {
      closeComboMenus();
    }
  });
}

function setComboActiveOption(wrap, nextIndex) {
  const options = Array.from(wrap?.querySelectorAll('.combo-option') || []);
  if (!options.length) return;
  const bounded = (nextIndex + options.length) % options.length;
  wrap.dataset.activeIndex = String(bounded);
  options.forEach((option, index) => {
    const active = index === bounded;
    option.classList.toggle('active', active);
    option.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) {
      if (!option.id) option.id = `combo-option-${Date.now()}-${index}`;
      wrap.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView?.({ block: 'nearest' });
    }
  });
}

function selectComboOption(wrap, option) {
  const input = wrap?.querySelector?.('input');
  const name = option?.dataset.value || option?.querySelector?.('.container-pill-label')?.textContent || '';
  if (!input || !name) return;
  input.value = name;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  closeComboMenus();
  input.focus();
}

export function readComboValue(combo) {
  const field = combo?.matches?.('.rules-container-input')
    ? combo
    : combo?.querySelector?.('input');
  return field?.value?.trim() || '';
}

export function setComboValue(combo, value) {
  const field = combo?.matches?.('.rules-container-input')
    ? combo
    : combo?.querySelector?.('input');
  if (field) field.value = value;
}

export function setComboDisabled(combo, disabled) {
  const field = combo?.matches?.('.rules-container-input')
    ? combo
    : combo?.querySelector?.('input');
  const toggle = combo?.querySelector?.('.combo-toggle');
  if (field) field.disabled = disabled;
  if (toggle) toggle.disabled = disabled;
}

export function comboField({
  value = '',
  inputId = '',
  wrapClass = 'combo-field rules-container-combo',
  inputClass = 'field rules-container-input',
  toggleAriaLabel = 'Show containers',
  getItems = () => [],
  buildItemIcon = null,
} = {}) {
  bindOutsideClickOnce();

  const wrap = ce('span');
  wrap.className = wrapClass;

  const input = ce('input');
  input.type = 'text';
  input.className = inputClass;
  input.autocomplete = 'off';
  input.value = value;
  if (inputId) input.id = inputId;

  const toggle = ce('button');
  toggle.type = 'button';
  toggle.className = 'combo-toggle';
  toggle.setAttribute('aria-label', toggleAriaLabel);
  toggle.appendChild(buildIcon('chevron'));

  const openMenu = ({ filter = '' } = {}) => {
    closeComboMenus(wrap);
    wrap.querySelector('.combo-menu')?.remove();

    const menu = ce('div');
    menu.className = 'combo-menu';
    menu.setAttribute('role', 'listbox');

    const allNames = getItems();
    const needle = String(filter || '').trim().toLowerCase();
    const names = needle
      ? allNames.filter((name) => name.toLowerCase().includes(needle))
      : allNames;

    if (names.length === 0) {
      const empty = ce('div');
      empty.className = 'combo-empty';
      empty.textContent = needle
        ? `New container "${filter.trim()}"`
        : 'No containers';
      menu.appendChild(empty);
    } else {
      names.forEach((name) => {
        const option = ce('button');
        option.type = 'button';
        option.className = 'combo-option';
        option.dataset.value = name;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        if (buildItemIcon) {
          option.append(buildItemIcon(name), document.createTextNode(name));
        } else {
          option.textContent = name;
        }
        option.addEventListener('click', () => selectComboOption(wrap, option));
        menu.appendChild(option);
      });
    }

    wrap.appendChild(menu);
    wrap.classList.add('open');
    setComboActiveOption(wrap, Math.max(0, names.indexOf(input.value)));
  };

  toggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (wrap.classList.contains('open')) {
      closeComboMenus();
      return;
    }
    openMenu();
    input.focus();
  });

  input.addEventListener('input', () => {
    openMenu({ filter: input.value });
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!wrap.classList.contains('open')) {
        openMenu();
      } else {
        setComboActiveOption(wrap, Number(wrap.dataset.activeIndex || '0') + 1);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!wrap.classList.contains('open')) {
        openMenu();
      } else {
        setComboActiveOption(wrap, Number(wrap.dataset.activeIndex || '0') - 1);
      }
    } else if (event.key === 'Enter' && wrap.classList.contains('open')) {
      const option = wrap.querySelectorAll('.combo-option')[Number(wrap.dataset.activeIndex || '0')];
      if (option) {
        event.preventDefault();
        event.stopPropagation();
        selectComboOption(wrap, option);
      }
    } else if (event.key === 'Escape' && wrap.classList.contains('open')) {
      event.stopPropagation();
      closeComboMenus();
    }
  });

  wrap.append(input, toggle);
  return wrap;
}
