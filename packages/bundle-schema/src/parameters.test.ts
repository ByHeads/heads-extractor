import { describe, it, expect } from 'vitest';
import { Parameter, paramSubstitution } from './parameters.js';

describe('paramSubstitution', () => {
  it('returns the trueValue when a boolean parameter is true', () => {
    const p = Parameter.parse({
      name: 'flag',
      label: 'Flag',
      type: 'boolean',
      trueValue: 'YES',
      falseValue: 'NO',
    });
    expect(paramSubstitution(p, true)).toBe('YES');
  });

  it('returns the falseValue when a boolean parameter is false', () => {
    const p = Parameter.parse({
      name: 'flag',
      label: 'Flag',
      type: 'boolean',
      trueValue: '',
      falseValue: '~where(status=Active)',
    });
    expect(paramSubstitution(p, false)).toBe('~where(status=Active)');
  });

  it('falls back to the boolean default when the value is undefined', () => {
    const p = Parameter.parse({
      name: 'flag',
      label: 'Flag',
      type: 'boolean',
      default: true,
      trueValue: 'YES',
      falseValue: 'NO',
    });
    expect(paramSubstitution(p, undefined)).toBe('YES');
  });

  it('returns the string value as-is for string parameters', () => {
    const p = Parameter.parse({ name: 'q', label: 'Q', type: 'string' });
    expect(paramSubstitution(p, 'hello')).toBe('hello');
  });

  it('returns "" when a non-boolean value is null', () => {
    const p = Parameter.parse({ name: 'q', label: 'Q', type: 'string' });
    expect(paramSubstitution(p, null)).toBe('');
  });

  it('wraps a non-empty value via the template when one is set', () => {
    const p = Parameter.parse({
      name: 'createdByAgent',
      label: 'Created by',
      type: 'apiFetched',
      request: { path: '/api/v1/users' },
      valueExpr: 'id',
      labelExpr: 'name',
      template: '~where(createdBy/identifiers/com.heads.seedID={value})',
    });
    expect(paramSubstitution(p, 'admin')).toBe(
      '~where(createdBy/identifiers/com.heads.seedID=admin)',
    );
  });

  it('substitutes "" for a templated parameter when the value is empty', () => {
    const p = Parameter.parse({
      name: 'createdByAgent',
      label: 'Created by',
      type: 'apiFetched',
      request: { path: '/api/v1/users' },
      valueExpr: 'id',
      labelExpr: 'name',
      template: '~where(createdBy/identifiers/com.heads.seedID={value})',
    });
    expect(paramSubstitution(p, '')).toBe('');
    expect(paramSubstitution(p, undefined)).toBe('');
  });

  it('renders multi-value params via itemTemplate + join + outer template', () => {
    const p = Parameter.parse({
      name: 'posTerminals',
      label: 'POS terminals',
      type: 'apiFetched',
      multiple: true,
      request: { path: '/api/v1/pos-terminals' },
      valueExpr: 'identifiers/posTerminalName',
      labelExpr: 'identifiers/posTerminalName',
      itemTemplate: 'posTerminal/identifiers/posTerminalName={value}',
      template: '~either({value})',
    });
    expect(paramSubstitution(p, ['Kassa 1', 'Kassa 2'])).toBe(
      '~either(posTerminal/identifiers/posTerminalName=Kassa 1,posTerminal/identifiers/posTerminalName=Kassa 2)',
    );
  });

  it('substitutes "" when a multi-value parameter has an empty array', () => {
    const p = Parameter.parse({
      name: 'posTerminals',
      label: 'POS terminals',
      type: 'apiFetched',
      multiple: true,
      request: { path: '/api/v1/pos-terminals' },
      valueExpr: 'id',
      labelExpr: 'name',
      itemTemplate: 'foo={value}',
      template: '~either({value})',
    });
    expect(paramSubstitution(p, [])).toBe('');
  });

  it('accepts groupExpr on an apiFetched parameter', () => {
    const p = Parameter.parse({
      name: 'posTerminals',
      label: 'POS terminals',
      type: 'apiFetched',
      multiple: true,
      defaultAll: true,
      request: { path: '/api/v1/pos-terminals' },
      valueExpr: 'identifiers/posTerminalName',
      labelExpr: 'identifiers/posTerminalName',
      groupExpr: 'associatedNode/name',
    });
    if (p.type === 'apiFetched') {
      expect(p.groupExpr).toBe('associatedNode/name');
      expect(p.defaultAll).toBe(true);
    }
  });
});
