import test from 'node:test';
import assert from 'node:assert/strict';
import { marketplaceBrands, pickedBrand, userBrands } from '../lib/profitLoss/brands.js';

// A brand is the user's, not a marketplace's (lib/profitLoss/brands.js).

const companies = [
  { marketplace: 'Meesho', brand: 'Barmeto' },
  { marketplace: 'Meesho', brand: 'Second Brand' },
  { marketplace: 'Flipkart', brand: 'barmeto ' }, // the same brand, typed another way
  { marketplace: 'Myntra', brand: 'Only Myntra' },
  { marketplace: 'Myntra', brand: '' },
];

test('the Brand picker lists every brand of every marketplace, each once', () => {
  assert.deepEqual(userBrands(companies), ['Barmeto', 'Second Brand', 'Only Myntra']);
  assert.deepEqual(userBrands([]), []);
  assert.deepEqual(userBrands(null), []);
});

test('switching marketplace keeps the brand picked', () => {
  const brands = userBrands(companies);
  // "Second Brand" has no Flipkart or Myntra account — still picked.
  assert.equal(pickedBrand('Second Brand', brands), 'Second Brand');
  assert.equal(pickedBrand('only myntra', brands), 'Only Myntra'); // spelled as the list has it
  // Gone only once it's no longer one of the user's.
  assert.equal(pickedBrand('Deleted Brand', brands), null);
  assert.equal(pickedBrand(null, brands), null);
});

test('All Companies still lists only the active marketplace\'s own accounts', () => {
  assert.deepEqual(marketplaceBrands(companies, 'Meesho'), ['Barmeto', 'Second Brand']);
  assert.deepEqual(marketplaceBrands(companies, ' flipkart'), ['barmeto']);
  assert.deepEqual(marketplaceBrands(companies, 'Amazon'), []);
});
