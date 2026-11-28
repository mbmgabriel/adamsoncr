function budgetEntries(entries) {
  if (!Array.isArray(entries)) {
    throw Object.assign(new Error('Budget breakdowns must be an array.'), { status: 400 });
  }

  return entries.map(entry => {
    const { fund_id, amount, custom_name } = entry || {};
    if (custom_name == null) return { fund_id, amount };

    const name = typeof custom_name === 'string' ? custom_name.trim() : '';
    if (!name || name.length > 150) {
      throw Object.assign(new Error('Enter a custom budget item name of up to 150 characters.'), { status: 400 });
    }
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(String(amount)) || Number(amount) <= 0) {
      throw Object.assign(new Error('Enter a custom budget amount from ₱0.01 to ₱99,999,999.99.'), { status: 400 });
    }
    return { fund_id: null, amount, custom_name: name };
  });
}

module.exports = { budgetEntries };
