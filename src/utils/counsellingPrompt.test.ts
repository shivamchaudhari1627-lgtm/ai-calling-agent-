import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOutboundCounsellingSystemInstruction,
  buildOutboundFallbackGreetingText,
  buildOutboundGreetingPrompt,
  cleanVoiceModelOutputText,
  resolveVerifiedStudentName,
  substituteStudentTemplateVariables,
} from './counsellingPrompt.ts';
import { getDefaultPromptForLanguage, isLegacyGenericOutboundPrompt } from './sheetSchema.ts';

test('resolveVerifiedStudentName clears blank and generic placeholder labels', () => {
  assert.equal(resolveVerifiedStudentName('Rohan Deshmukh'), 'Rohan Deshmukh');
  assert.equal(resolveVerifiedStudentName('  "Sneha   Patel" '), 'Sneha Patel');
  assert.equal(resolveVerifiedStudentName(''), '');
  assert.equal(resolveVerifiedStudentName('Unnamed Customer'), '');
  assert.equal(resolveVerifiedStudentName('Customer'), '');
  assert.equal(resolveVerifiedStudentName('Unknown'), '');
  assert.equal(resolveVerifiedStudentName('N/A'), '');
  assert.equal(resolveVerifiedStudentName('Student'), '');
});

test('substituteStudentTemplateVariables replaces standard and dynamic Google Sheet placeholders', () => {
  const script =
    'Namaste [Student Name], main Parul University se bol rahi hoon. Aapne {{12th Stream}} ke baad {Course} ke liye enquiry ki thi from {City}.';
  const resolved = substituteStudentTemplateVariables(script, {
    name: 'Karan Verma',
    location: 'Ahmedabad',
    phone: '+919876543210',
    extraFields: {
      '12th Stream': 'PCM',
      Course: 'B.Tech CSE',
    },
  });

  assert.equal(
    resolved,
    'Namaste Karan Verma, main Parul University se bol rahi hoon. Aapne PCM ke baad B.Tech CSE ke liye enquiry ki thi from Ahmedabad.'
  );
});

test('buildOutboundCounsellingSystemInstruction grounds multiple student profiles and Parul rules accurately', () => {
  const customParulPrompt =
    'Greet {name} warmly from Parul University Admissions. Understand their 12th stream and suggest B.Tech or BBA accordingly.';

  const instrA = buildOutboundCounsellingSystemInstruction({
    language: 'Hinglish',
    basePrompt: customParulPrompt,
    student: {
      name: 'Rohan Deshmukh',
      phone: '+919820411209',
      location: 'Pune',
      extraFields: { '12th Stream': 'PCM', 'Preferred Course': 'Computer Science' },
    },
  });

  assert.match(instrA, /Verified Student Name: Rohan Deshmukh/);
  assert.match(instrA, /Greet Rohan Deshmukh warmly from Parul University Admissions/);
  assert.match(instrA, /12th Stream: PCM/);
  assert.match(instrA, /Preferred Course: Computer Science/);
  assert.match(instrA, /ONE short question per turn/);
  assert.match(instrA, /NEVER repeat/);
  assert.match(instrA, /ZERO FABRICATION/);
  assert.match(instrA, /end_call/);

  const instrB = buildOutboundCounsellingSystemInstruction({
    language: 'English',
    basePrompt: getDefaultPromptForLanguage('English'),
    student: {
      name: 'Sneha Patel',
      phone: '+919811294830',
      location: 'Vadodara',
      extraFields: { Stream: 'PCB', Interest: 'Pharmacy' },
    },
  });

  assert.match(instrB, /Verified Student Name: Sneha Patel/);
  assert.match(instrB, /Parul University/);
  assert.doesNotMatch(instrB, /Rohan Deshmukh/);
});

test('missing or placeholder student name instructs model to ask name instead of inventing one', () => {
  const instr = buildOutboundCounsellingSystemInstruction({
    language: 'Hindi',
    basePrompt: getDefaultPromptForLanguage('Hindi'),
    student: {
      name: 'Unnamed Customer',
      phone: '+919999988888',
    },
  });

  assert.match(instr, /NOT PROVIDED in the Google Sheet/);
  assert.doesNotMatch(instr, /Unnamed Customer/);

  const greetingPrompt = buildOutboundGreetingPrompt({
    language: 'Hinglish',
    studentName: 'Unnamed Customer',
    basePrompt: getDefaultPromptForLanguage('Hinglish'),
  });
  assert.match(greetingPrompt, /ask their name first/i);
  assert.doesNotMatch(greetingPrompt, /Unnamed Customer/);

  const fallback = buildOutboundFallbackGreetingText({
    language: 'Hinglish',
    studentName: 'Unnamed Customer',
    basePrompt: getDefaultPromptForLanguage('Hinglish'),
  });
  assert.match(fallback, /Parul University/i);
  assert.match(fallback, /naam jaan sakti hoon/i);
  assert.doesNotMatch(fallback, /Unnamed Customer|VaaniDial/i);
});

test('cleanVoiceModelOutputText strips outer quotes, thoughts, and stage notes', () => {
  assert.equal(
    cleanVoiceModelOutputText('<thought>internal reasoning</thought> "Namaste Rohan! (smiling) Kya abhi baat ho sakti hai?"'),
    'Namaste Rohan! Kya abhi baat ho sakti hai?'
  );
  assert.equal(isLegacyGenericOutboundPrompt('You are a polite, natural Hinglish outbound calling assistant for Indian customers.'), true);
  assert.equal(isLegacyGenericOutboundPrompt(getDefaultPromptForLanguage('Hinglish')), false);
});
