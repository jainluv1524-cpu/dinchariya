import assert from 'node:assert/strict';
import {
  parseOcrTextToPasteLines,
  parseOcrWordsToTimetable,
  parseTsvWords,
} from '../src/utils/timetableOcr.ts';

function word(text, left, top, width = 60, height = 22, conf = 92) {
  return { text, left, top, width, height, conf };
}

// 1. Standard Days-as-Rows text with 9-10 and dot times + noise/rooms
const rowsText = `
  TIME 09:00-10:00 10.00-11.00 11:15 to 12:15 1:15-2:15
  Mon DBMS LH2 OS CN LUNCH MATH
  Tuesday AI R-204 ML BREAK DBMS
  Thu CS-301 JAVA
`;
const r1 = parseOcrTextToPasteLines(rowsText);
console.log('TEST 1 (Rows text):\n' + r1.pasteText);
assert.equal(r1.detectedDays, 3);
assert.equal(r1.layout, 'rows');
assert.match(r1.pasteText, /Mon: 09:00-10:00 DBMS, 10:00-11:00 OS, 11:15-12:15 CN, 13:15-14:15 MATH/);

// 2. Transposed Days-as-Columns text (Days across top, Time slots down left)
const colsText = `
  Time     Mon    Tue    Wed    Thu    Fri
  9-10     DBMS   OS     CN     AI     ML
  10-11    MATH   DBMS   OS     JAVA   CN
  11-12    LUNCH  LUNCH  LUNCH  LUNCH  LUNCH
  12-1     DSA    AI     ML     DBMS   OS
`;
const r2 = parseOcrTextToPasteLines(colsText);
console.log('\nTEST 2 (Columns/transposed text):\n' + r2.pasteText);
assert.equal(r2.detectedDays, 5);
assert.equal(r2.layout, 'columns');
assert.match(r2.pasteText, /Mon: 09:00-10:00 DBMS, 10:00-11:00 MATH, 12:00-13:00 DSA/);

// 3. Coordinate-aware TSV Grid (Days as Rows with EMPTY/FREE middle slot!)
const gridWords = [
  // Time header row (y=10)
  word('09:00-10:00', 150, 10, 110),
  word('10:00-11:00', 300, 10, 110),
  word('11:00-12:00', 450, 10, 110),
  word('14:00-15:00', 600, 10, 110),
  // Mon row (y=60) — empty slot at 11:00-12:00!
  word('Monday', 20, 60, 80),
  word('DBMS', 155, 60, 50),
  word('Lab', 210, 60, 35),
  word('OS', 325, 60, 35),
  word('CN', 625, 60, 35), // should snap to 14:00-15:00!
  // Tue row (y=110) with OCR typo "Tve"
  word('Tve', 20, 110, 45),
  word('MATH', 160, 110, 55),
  word('AI', 475, 110, 30), // snaps to 11:00-12:00!
];
const r3 = parseOcrWordsToTimetable(gridWords);
console.log('\nTEST 3 (Grid coords with empty period + multi-word lab + typo):\n' + r3.pasteText);
assert.equal(r3.detectedDays, 2);
assert.equal(r3.detectedClasses, 5);
assert.match(r3.pasteText, /Mon: 09:00-10:00 DBMSLAB, 10:00-11:00 OS, 14:00-15:00 CN/);
assert.match(r3.pasteText, /Tue: 09:00-10:00 MATH, 11:00-12:00 AI/);

// 4. Coordinate-aware TSV Grid (Days as Columns / Transposed with time split across tokens)
const transWords = [
  // Header row
  word('Time', 20, 10, 50),
  word('Mon', 150, 10, 50),
  word('Tue', 280, 10, 50),
  word('Wed', 410, 10, 50),
  // Row 1: split time tokens ["09:00", "-", "10:00"]
  word('09:00', 10, 60, 42),
  word('-', 55, 60, 8),
  word('10:00', 66, 60, 42),
  word('DBMS', 150, 60, 50),
  word('OS', 410, 60, 40), // Tue is empty!
  // Row 2
  word('10:00-11:00', 10, 110, 95),
  word('AI', 155, 110, 30),
  word('ML', 285, 110, 35),
];
const r4 = parseOcrWordsToTimetable(transWords);
console.log('\nTEST 4 (Transposed coords with split time tokens):\n' + r4.pasteText);
assert.equal(r4.detectedDays, 3);
assert.equal(r4.layout, 'columns');
assert.match(r4.pasteText, /Mon: 09:00-10:00 DBMS, 10:00-11:00 AI/);
assert.match(r4.pasteText, /Tue: 10:00-11:00 ML/);
assert.match(r4.pasteText, /Wed: 09:00-10:00 OS/);

// 5. TSV parser ignores low-conf border junk
const sampleTsv = [
  'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
  '5\t1\t1\t1\t1\t1\t10\t10\t2\t40\t95\t|',
  '5\t1\t1\t1\t1\t2\t20\t10\t60\t22\t91\tMon',
  '5\t1\t1\t1\t1\t3\t90\t10\t50\t22\t5\tnoise',
].join('\n');
const tsvWords = parseTsvWords(sampleTsv);
assert.equal(tsvWords.length, 1);
assert.equal(tsvWords[0].text, 'Mon');

console.log('\nALL 5 OCR PARSER TESTS PASSED!');
