function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}
function calendarDate(value) {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value)
  )
    return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
function parsePeriod(query = {}) {
  const type = query.period || "all";
  if (type === "all") return { type, label: "All time" };
  if (type === "month") {
    if (
      typeof query.month !== "string" ||
      !/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(query.month)
    )
      invalid("Choose a valid month.");
    const [year, month] = query.month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      type,
      start: `${query.month}-01`,
      end: `${query.month}-${lastDay}`,
      label: new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${query.month}-01T00:00:00Z`)),
    };
  }
  if (type === "quarter") {
    if (
      typeof query.year !== "string" ||
      !/^[1-9][0-9]{3}$/.test(query.year) ||
      typeof query.quarter !== "string" ||
      !/^[1-4]$/.test(query.quarter)
    )
      invalid("Choose a valid quarter and year.");
    const month = (Number(query.quarter) - 1) * 3 + 1;
    const endMonth = month + 2;
    const lastDay = new Date(
      Date.UTC(Number(query.year), endMonth, 0),
    ).getUTCDate();
    return {
      type,
      start: `${query.year}-${String(month).padStart(2, "0")}-01`,
      end: `${query.year}-${String(endMonth).padStart(2, "0")}-${lastDay}`,
      label: `Q${query.quarter} ${query.year}`,
    };
  }
  if (type === "range") {
    if (
      !calendarDate(query.from) ||
      !calendarDate(query.to) ||
      query.from > query.to
    )
      invalid("Choose a valid date range with the start on or before the end.");
    return {
      type,
      start: query.from,
      end: query.to,
      label: `${query.from} – ${query.to}`,
    };
  }
  invalid("Choose a supported analytics period.");
}
function withinPeriod(row, fields, period) {
  if (!period || period.type === "all") return true;
  const value = fields.map((field) => row[field]).find(Boolean);
  if (!value) return false;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type).value;
  const day = `${part("year")}-${part("month")}-${part("day")}`;
  return day >= period.start && day <= period.end;
}
module.exports = { parsePeriod, withinPeriod };
