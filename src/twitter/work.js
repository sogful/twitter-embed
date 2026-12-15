const employment = {
  FULL_TIME: "Full-time",
  PART_TIME: "Part-time",
  SELF_EMPLOYED: "Self-employed",
  FREELANCE: "Freelance",
  CONTRACT: "Contract",
  INTERNSHIP: "Internship",
  APPRENTICESHIP: "Apprenticeship",
  SEASONAL: "Seasonal",
};

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function date(year, month) {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return null;
  return {year, month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : null};
}

export function normalizework(data) {
  if (!Array.isArray(data?.entries)) return undefined;
  return data.entries.flatMap((entry) => {
    const title = text(entry?.title);
    if (!title) return [];
    return [{
      title,
      company: text(entry.company_name),
      employment: Object.hasOwn(employment, entry.employment_type) ? employment[entry.employment_type] : "",
      location: text(entry.location),
      start: date(entry.start_year, entry.start_month),
      end: date(entry.end_year, entry.end_month),
      image: entry.company_image?.result?.media_info?.original_img_url,
    }];
  });
}
