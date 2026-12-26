export function calendarToday(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Colombo' }).format(now);
}

export function ageOn(birthday, today = calendarToday()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday || '') || birthday.startsWith('0000') || birthday > today) return null;
  const date = new Date(`${birthday}T00:00:00Z`);
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== birthday) return null;
  return Number(today.slice(0, 4)) - Number(birthday.slice(0, 4)) - Number(today.slice(5) < birthday.slice(5));
}

export function normalizePhone(countryCode, phone) {
  const value = phone.trim().replace(/[\s()-]/g, '');
  if (!value) return null;
  const code = countryCode.trim();
  const number = value.startsWith('+') ? value : `${code}${code === '+94' ? value.replace(/^0/, '') : value}`;
  if (!/^\+[1-9]\d{6,14}$/.test(number) || (!value.startsWith('+') && !/^\+[1-9]\d{0,2}$/.test(code))) {
    throw new Error('Enter a valid international phone number, including its country code.');
  }
  return number;
}

export function measurementValue(value) {
  const text = String(value ?? '').trim();
  return /^\d+(?:\.\d{1,2})?$/.test(text) && Number(text) > 0 && Number(text) <= 999.99 ? Number(text) : null;
}

export const bmiCategories = [
  { label: 'Underweight', color: '#60a5fa', start: 10, end: 18.5 },
  { label: 'Normal weight', color: '#b6ff00', start: 18.5, end: 25 },
  { label: 'Overweight', color: '#fbbf24', start: 25, end: 30 },
  { label: 'Obesity', color: '#fb7185', start: 30, end: 45 },
];

export function bmiFor(height, weight, age) {
  const cm = measurementValue(height);
  const kg = measurementValue(weight);
  if (!cm || !kg) return null;
  const value = kg / ((cm / 100) ** 2);
  if (age === null || age < 18) return { display: value.toFixed(1) };
  const index = bmiCategories.findIndex(category => value < category.end);
  const category = bmiCategories[index === -1 ? bmiCategories.length - 1 : index];
  const fraction = Math.max(0, Math.min(1, (value - category.start) / (category.end - category.start)));
  return { display: value.toFixed(1), category, position: (bmiCategories.indexOf(category) + fraction) * 25 };
}
