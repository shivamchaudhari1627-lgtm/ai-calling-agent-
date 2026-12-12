import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectMemberGender,
  getCallGroupLabel,
  selectCallableGroupCustomers,
} from './memberGrouping.ts';
import { parseSheetValuesToCustomers } from './sheetSchema.ts';

test('detectMemberGender identifies men and women accurately from Gender columns, salutations, and Indian/global names', () => {
  // Explicit sheet column takes top priority
  assert.equal(
    detectMemberGender({ name: 'Kiran Sharma', genderColumnValue: 'Female' }).gender,
    'female'
  );
  assert.equal(
    detectMemberGender({ name: 'Kiran Sharma', genderColumnValue: 'M' }).gender,
    'male'
  );
  assert.equal(
    detectMemberGender({ name: 'Test User', extraFields: { Category: 'Girls Hostel' } }).gender,
    'female'
  );

  // Salutations / honorifics
  assert.equal(detectMemberGender({ name: 'Mr. R. K. Verma' }).gender, 'male');
  assert.equal(detectMemberGender({ name: 'Mrs. S. Nair' }).gender, 'female');
  assert.equal(detectMemberGender({ name: 'Miss Anjali' }).gender, 'female');
  assert.equal(detectMemberGender({ name: 'Smt. Meera Devi' }).gender, 'female');

  // Indian & international first names without any Gender column
  assert.equal(detectMemberGender({ name: 'Shivam Chaudhari' }).gender, 'male');
  assert.equal(detectMemberGender({ name: 'Rahul Verma' }).gender, 'male');
  assert.equal(detectMemberGender({ name: 'Priya Singh' }).gender, 'female');
  assert.equal(detectMemberGender({ name: 'Ananya Sharma' }).gender, 'female');
  assert.equal(detectMemberGender({ name: 'Pooja Kumari' }).gender, 'female');
  assert.equal(detectMemberGender({ name: 'Dr. Neha Kulkarni' }).gender, 'female');

  // Middle/surname gendered cues for uncommon first names
  assert.equal(detectMemberGender({ name: 'Phoolmati Devi' }).gender, 'female');
  assert.equal(detectMemberGender({ name: 'Harpreet Kaur' }).gender, 'female');
  assert.equal(detectMemberGender({ name: 'Rambharose Kumar' }).gender, 'male');

  // Truly ambiguous / unisex names without Gender column remain unknown
  assert.equal(detectMemberGender({ name: 'Kiran Patel' }).gender, 'unknown');
});

test('selectCallableGroupCustomers filters Everyone, All Men, and All Women/Girls while respecting DND, valid phone, and retry option', () => {
  const parsed = parseSheetValuesToCustomers([
    ['Customer Name', 'Phone Number', 'Gender', 'Call Status', 'DND'],
    ['Shivam Chaudhari', '9876543210', '', 'Pending', ''],
    ['Priya Sharma', '9876543211', '', 'Pending', ''],
    ['Rahul Verma', '9876543212', 'Male', 'Completed', ''],
    ['Ananya Iyer', '9876543213', 'Female', 'Pending', 'Yes'],
    ['Neha Gupta', '9876543214', '', 'No Answer', ''],
    ['Kiran Patel', '9876543215', '', 'Pending', ''],
    ['Amit Singh', '123', 'Male', 'Pending', ''],
  ]);

  assert.equal(parsed.customers[0].gender, 'male');
  assert.equal(parsed.customers[1].gender, 'female');
  assert.equal(parsed.customers[2].gender, 'male');
  assert.equal(parsed.customers[3].gender, 'female');
  assert.equal(parsed.customers[4].gender, 'female');
  assert.equal(parsed.customers[5].gender, 'unknown');

  // Pending only + DND respected
  const everyonePending = selectCallableGroupCustomers(parsed.customers, 'everyone', {
    respectDndColumn: true,
    includePreviouslyCalled: false,
  });
  assert.deepEqual(
    everyonePending.map((c) => c.name),
    ['Shivam Chaudhari', 'Priya Sharma', 'Kiran Patel']
  );

  const menPending = selectCallableGroupCustomers(parsed.customers, 'men', {
    respectDndColumn: true,
    includePreviouslyCalled: false,
  });
  assert.deepEqual(
    menPending.map((c) => c.name),
    ['Shivam Chaudhari']
  );

  // Include previously called members
  const womenAll = selectCallableGroupCustomers(parsed.customers, 'women', {
    respectDndColumn: true,
    includePreviouslyCalled: true,
  });
  assert.deepEqual(
    womenAll.map((c) => c.name),
    ['Priya Sharma', 'Neha Gupta']
  );

  const menAll = selectCallableGroupCustomers(parsed.customers, 'men', {
    respectDndColumn: true,
    includePreviouslyCalled: true,
  });
  assert.deepEqual(
    menAll.map((c) => c.name),
    ['Shivam Chaudhari', 'Rahul Verma']
  );

  assert.equal(getCallGroupLabel('everyone'), 'Everyone');
  assert.equal(getCallGroupLabel('men'), 'All Men');
  assert.equal(getCallGroupLabel('women'), 'All Women / Girls');
});
