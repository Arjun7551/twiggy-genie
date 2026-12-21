
import fs from "node:fs";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";

const input = "data/source/1797832421911-twiggy_genie_v1/twiggy_genie_v1/dishes.csv";
const output = "data/dishes_import.csv";

// Read and parse the original CSV
const csv = fs.readFileSync(input, "utf8");

const records = parse(csv, {
  columns: true,
  skip_empty_lines: true,
  trim: true,
});

// Convert semicolon-separated allergens into PostgreSQL arrays
for (const dish of records) {
  const allergens = dish.allergens
    ? dish.allergens.split(";").map(value => value.trim())
    : [];

  dish.allergens = `{${allergens.join(",")}}`;

  // Normalize Boolean values
  const jainValue = String(dish.jain_friendly ?? "")
  .trim()
  .toLowerCase();

dish.jain_friendly = jainValue === "true" ? "true" : "false";
}

// Generate the converted CSV
const result = stringify(records, {
  header: true,
  quoted: true
});

fs.writeFileSync(output, result, "utf8");

console.log(`Converted ${records.length} dishes.`);
console.log(`Output: ${output}`);
