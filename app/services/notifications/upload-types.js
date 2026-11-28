const path = require('node:path');
const { CFB } = require('xlsx');
const { fileType: existingFileType } = require('../monitoring/upload-types');

function fileType(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  if (!['.doc', '.docx'].includes(extension)) return existingFileType(file);
  const signature = extension === '.docx'
    ? Buffer.from([80, 75, 3, 4])
    : Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]);
  if (!file.buffer.subarray(0, signature.length).equals(signature)) return null;
  try {
    const container = CFB.read(file.buffer, { type: 'buffer' });
    if (extension === '.docx' && CFB.find(container, '/word/document.xml') && CFB.find(container, '/[Content_Types].xml')) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (extension === '.doc' && CFB.find(container, '/WordDocument')) return 'application/msword';
  } catch { return null; }
  return null;
}

module.exports = { fileType };
