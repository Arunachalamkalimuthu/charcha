/** Countries with population data in data/. Anywhere else, the AI invents the basic facts too. */
export const COUNTRIES = [
  { id: "belgium", name: "Belgium", region: "Region" },
  { id: "brazil", name: "Brazil", region: "State" },
  { id: "el-salvador", name: "El Salvador", region: "Department" },
  { id: "france", name: "France", region: "Department" },
  { id: "germany", name: "Germany", region: "State" },
  { id: "india", name: "India", region: "State" },
  { id: "japan", name: "Japan", region: "Prefecture" },
  { id: "singapore", name: "Singapore", region: "Planning area" },
  { id: "south-korea", name: "South Korea", region: "Province" },
  { id: "united-kingdom", name: "United Kingdom", region: "Region" },
  { id: "united-states", name: "United States", region: "State" },
  { id: "vietnam", name: "Vietnam", region: "Region" },
] as const;

export const DEFAULT_COUNTRY = "India";
export const withData = (country: string) => COUNTRIES.find((c) => c.name.toLowerCase() === country.trim().toLowerCase());

export const peopleSource = (country: string) => (withData(country)
  ? `Age, place, education and job are sampled from NVIDIA Nemotron-Personas (${withData(country)!.name}, CC BY 4.0). The AI invented the personalities.`
  : `There is no population data for ${country} here, so the AI invented everything about these people, including age, place and job. They do not reflect the country's real mix.`);
