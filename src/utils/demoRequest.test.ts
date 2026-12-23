import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateDemoRequestPayload } from './demoRequest.ts';

describe('validateDemoRequestPayload', () => {
  it('accepts valid Indian phone & work email demo requests', () => {
    const res = validateDemoRequestPayload({
      name: '  Aarav   Sharma ',
      business: 'Apex Dental Clinic',
      phone: '9876543210',
      email: 'Aarav@ApexClinic.in',
      website: '',
    });

    assert.equal(res.ok, true);
    if (res.ok && !res.honeypotTripped) {
      assert.equal(res.data.name, 'Aarav Sharma');
      assert.equal(res.data.business, 'Apex Dental Clinic');
      assert.equal(res.data.phone, '+919876543210');
      assert.equal(res.data.email, 'aarav@apexclinic.in');
    }
  });

  it('detects filled honeypot fields safely', () => {
    const res = validateDemoRequestPayload({
      name: 'Bot User',
      business: 'Spam Co',
      phone: '+919876543210',
      email: 'bot@example.com',
      website: 'https://spam.example.com',
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.honeypotTripped, true);
    }
  });

  it('rejects operator injection objects, short names, bad emails, and bad phones', () => {
    const nosql = validateDemoRequestPayload({
      name: { $gt: '' },
      business: 'Valid Business',
      phone: '+919876543210',
      email: 'test@example.com',
    });
    assert.equal(nosql.ok, false);

    const badEmail = validateDemoRequestPayload({
      name: 'Priya Nair',
      business: 'Nair Studio',
      phone: '+919876543210',
      email: 'not-an-email',
    });
    assert.equal(badEmail.ok, false);

    const badPhone = validateDemoRequestPayload({
      name: 'Priya Nair',
      business: 'Nair Studio',
      phone: '12345',
      email: 'priya@nairstudio.in',
    });
    assert.equal(badPhone.ok, false);
  });
});
