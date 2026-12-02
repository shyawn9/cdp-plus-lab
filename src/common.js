// CDP+-specific: the shared model instance and naming helpers.
import { CDP_DATA } from './data.js';
import { CDPModel, SLOT_NAMES } from './cdp.js';

export const model = new CDPModel(CDP_DATA);

// The release's phoneme codes (CELEX/DRC notation, British English) → IPA
const IPA = {
  '1': 'eɪ', '2': 'aɪ', '3': 'ɜː', '4': 'ɔɪ', '5': 'əʊ', '6': 'aʊ', '7': 'ɪə', '8': 'eə', '9': 'ɔː', '#': 'ɑː', '{': 'æ',
  'D': 'ð', 'E': 'e', 'I': 'ɪ', 'J': 'tʃ', 'N': 'ŋ', 'Q': 'ɒ', 'S': 'ʃ', 'T': 'θ', 'U': 'ʊ', 'V': 'ʌ', 'Z': 'ʒ',
  '_': 'dʒ', 'i': 'iː', 'u': 'uː', 'j': 'j', 'x': 'x',
};
export const ipa = s => IPA[s] ?? s;
export const ipaStr = str => [...str].map(ipa).join('');
export const letterSym = l => (l === 26 ? '␣' : model.letterChars[l]);
export const phonSym = i => (i == null || i < 0 ? '' : ipa(model.phonemes[i]));
export const graphSym = g => (g == null || g < 0 ? '' : model.graphemes[g]);
export const slotName = s => SLOT_NAMES[s];
export const SLOT_LONG = ['first onset slot', 'second onset slot', 'third onset slot', 'vowel slot', 'first coda slot', 'second coda slot', 'third coda slot', 'fourth coda slot'];
export const num = (a, d = 2) => a.toFixed(d).replace(/^(-?)0\./, '$1.');

export function argmax(arr, off, n) { let b = 0, v = -1; for (let i = 0; i < n; i++) if (arr[off + i] > v) { v = arr[off + i]; b = i; } return [b, v]; }
// indices of the k largest values in arr[off .. off+n)
export function topK(arr, off, n, k) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = arr[off + i]; let j = out.length;
    while (j > 0 && arr[off + out[j - 1]] < v) j--;
    if (j < k) { out.splice(j, 0, i); if (out.length > k) out.pop(); }
  }
  return out;
}
