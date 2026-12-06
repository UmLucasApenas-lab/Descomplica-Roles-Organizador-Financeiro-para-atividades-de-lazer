import { describe, it, expect } from 'vitest';
import { formatCents, validatePixKey, generateBrCode } from '../index.js';

describe('shared utilities', () => {
  it('formats integer cents to BRL', () => {
    expect(formatCents(0)).toBe('R$\u00a00,00');
    expect(formatCents(1250)).toBe('R$\u00a012,50');
    expect(formatCents(-3500)).toBe('-R$\u00a035,00');
  });

  it('validates Pix keys by type', () => {
    expect(validatePixKey('cpf', '12345678901')).toBe(true);
    expect(validatePixKey('cpf', '123')).toBe(false);
    expect(validatePixKey('cnpj', '12345678000199')).toBe(true);
    expect(validatePixKey('cnpj', '12345')).toBe(false);
    expect(validatePixKey('email', 'ana@exemplo.com')).toBe(true);
    expect(validatePixKey('email', 'nao-e-email')).toBe(false);
    expect(validatePixKey('phone', '+5511999998888')).toBe(true);
    expect(validatePixKey('phone', '11999998888')).toBe(false);
    expect(validatePixKey('random', '550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(validatePixKey('random', 'not-a-uuid')).toBe(false);
  });

  it('generates valid EMV BR Code with normalized holder name and CRC16', () => {
    const code = generateBrCode({
      pixKey: 'ana@exemplo.com',
      holderName: 'João Antônio Conceição da Silva',
      amountCents: 3550,
    });
    expect(code.startsWith('000201')).toBe(true);
    expect(code).toContain('BR.GOV.BCB.PIX');
    expect(code).toContain('540535.50');
    expect(code).toContain('JOAO ANTONIO CONCEICAO DA');
    expect(code).toMatch(/6304[0-9A-F]{4}$/);
  });
});

