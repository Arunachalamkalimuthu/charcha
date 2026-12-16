/** How each country's dataset maps to Charcha's fields. Used only to build the data files. */
export interface Source {
  dataset: string; split: string; total: number; keep: number; blocks?: number;
  state: string; district?: string; zone?: string; language?: string;
  translate: Partial<Record<"sex" | "maritalStatus" | "education" | "zone" | "state" | "language", Record<string, string>>>;
  occupation?: (text: string) => string;
}
const EN = { Male: "Male", Female: "Female" };
const plain = (text: string) => text.replaceAll("_", " ");
const US = "AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,PR Puerto Rico,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming";
const JP = "北海道 Hokkaido,青森県 Aomori,岩手県 Iwate,宮城県 Miyagi,秋田県 Akita,山形県 Yamagata,福島県 Fukushima,茨城県 Ibaraki,栃木県 Tochigi,群馬県 Gunma,埼玉県 Saitama,千葉県 Chiba,東京都 Tokyo,神奈川県 Kanagawa,新潟県 Niigata,富山県 Toyama,石川県 Ishikawa,福井県 Fukui,山梨県 Yamanashi,長野県 Nagano,岐阜県 Gifu,静岡県 Shizuoka,愛知県 Aichi,三重県 Mie,滋賀県 Shiga,京都府 Kyoto,大阪府 Osaka,兵庫県 Hyogo,奈良県 Nara,和歌山県 Wakayama,鳥取県 Tottori,島根県 Shimane,岡山県 Okayama,広島県 Hiroshima,山口県 Yamaguchi,徳島県 Tokushima,香川県 Kagawa,愛媛県 Ehime,高知県 Kochi,福岡県 Fukuoka,佐賀県 Saga,長崎県 Nagasaki,熊本県 Kumamoto,大分県 Oita,宮崎県 Miyazaki,鹿児島県 Kagoshima,沖縄県 Okinawa";
const KR = "서울 Seoul,부산 Busan,대구 Daegu,인천 Incheon,광주 Gwangju,대전 Daejeon,울산 Ulsan,세종 Sejong,경기 Gyeonggi,강원 Gangwon,충청북 North Chungcheong,충청남 South Chungcheong,전북 North Jeolla,전라남 South Jeolla,경상북 North Gyeongsang,경상남 South Gyeongsang,제주 Jeju";
const pairs = (text: string) => Object.fromEntries(text.split(",").map((p) => [p.slice(0, p.indexOf(" ")), p.slice(p.indexOf(" ") + 1)]));
const dataset = (name: string) => `nvidia/Nemotron-Personas-${name}`;
const MILLION = 1_000_000;

export const SOURCES: Record<string, Source> = {
  "united-states": {
    dataset: dataset("USA"), split: "train", total: MILLION, keep: 3000, state: "state", district: "city", occupation: plain,
    translate: {
      sex: EN, state: pairs(US),
      maritalStatus: { never_married: "Never married", divorced: "Divorced", widowed: "Widowed", married_present: "Married", separated: "Separated" },
      education: { less_than_9th: "Less than 9th grade", "9th_12th_no_diploma": "9th to 12th grade, no diploma", high_school: "High school", some_college: "Some college", associates: "Associate degree", bachelors: "Bachelor's degree", graduate: "Graduate degree" },
    },
  },
  "united-kingdom": { dataset: dataset("UK"), split: "train", total: MILLION, keep: 3000, state: "region", district: "municipality", occupation: (t) => t.replace(/^\d+ /, ""), translate: { sex: EN } },
  singapore: { dataset: dataset("Singapore"), split: "train", total: 148_000, keep: 3000, state: "planning_area", translate: { sex: EN } },
  belgium: { dataset: dataset("Belgium"), split: "en_BE", total: 300_000, keep: 3000, state: "region", district: "municipality", translate: { sex: EN } },
  japan: {
    dataset: dataset("Japan"), split: "train", total: MILLION, keep: 3000, state: "prefecture",
    translate: {
      sex: { 男: "Male", 女: "Female" }, state: pairs(JP),
      maritalStatus: { 未婚: "Never married", "未婚 (子供あり)": "Never married, has children", 既婚: "Married", "既婚 (子供あり)": "Married, has children", 離別: "Divorced", "離別 (子供あり)": "Divorced, has children", 死別: "Widowed", "死別 (子供あり)": "Widowed, has children" },
      education: {
        中学卒: "Junior high school", 高校卒: "High school", 短大卒: "Junior college", 高専卒: "College of technology",
        "大学卒 文系": "University, humanities", "大学 文系": "University, humanities", "大学卒 理系": "University, sciences", "大学 理系": "University, sciences",
        "大学院卒 文系": "Graduate school, humanities", "大学院 文系": "Graduate school, humanities", "大学院卒 理系": "Graduate school, sciences", "大学院 理系": "Graduate school, sciences",
      },
    },
  },
  "south-korea": {
    dataset: dataset("Korea"), split: "train", total: MILLION, keep: 3000, state: "province", district: "district",
    translate: {
      sex: { 남자: "Male", 여자: "Female" }, state: pairs(KR),
      maritalStatus: { 미혼: "Never married", 이혼: "Divorced", 사별: "Widowed", 배우자있음: "Married" },
      education: { 무학: "No schooling", 초등학교: "Elementary school", 중학교: "Middle school", 고등학교: "High school", "2~3년제 전문대학": "2 to 3 year college", "4년제 대학교": "4 year university", 대학원: "Graduate school" },
    },
  },
  germany: {
    dataset: dataset("Germany"), split: "train", total: MILLION, keep: 3000, state: "bundesland", district: "kreis",
    translate: {
      sex: { Weiblich: "Female", Männlich: "Male" },
      maritalStatus: { Verheiratet: "Married", Ledig: "Single", Verwitwet: "Widowed", Geschieden: "Divorced", "Ohne Angabe": "Not stated", "Eingetragene Lebenspartnerschaften": "Registered partnership", "Eingetragene Lebenspartnerschaft aufgehoben": "Registered partnership ended", "Eingetr. Lebenspartner/-in verstorben": "Registered partner died" },
      education: { "Ohne beruflichen Bildungsabschluss": "No vocational qualification", "Lehre, Berufsausbildung im dualen System": "Apprenticeship", Fachschulabschluss: "Technical college", "Bachelor, Master, Diplom, Promotion": "University degree" },
    },
  },
  france: {
    dataset: dataset("France"), split: "train", total: MILLION, keep: 3000, state: "departement", district: "commune",
    translate: {
      sex: { Homme: "Male", Femme: "Female" },
      maritalStatus: { "Marié(e)": "Married", "Pacsé(e)": "Civil partnership", Concubinage: "Living with partner", "Divorcé(e)": "Divorced", "Veuf/veuve": "Widowed", Célibataire: "Single" },
      education: { "Sans diplôme ou CEP": "No diploma or primary certificate", Brevet: "Lower secondary (Brevet)", "CAP ou BEP": "Vocational (CAP or BEP)", Baccalauréat: "Baccalauréat", "Bac+2": "2 years after Baccalauréat", "Bac+3 ou Bac+4": "3 or 4 years after Baccalauréat", "Bac+5 ou plus": "5 or more years after Baccalauréat" },
    },
  },
  brazil: {
    dataset: dataset("Brazil"), split: "train", total: MILLION, keep: 3000, state: "state", district: "municipality",
    translate: {
      sex: { Masculino: "Male", Feminino: "Female" },
      maritalStatus: { Divorciado: "Divorced", Viúvo: "Widowed", Solteiro: "Single", "Desquitado ou separado judicialmente": "Legally separated", Casado: "Married" },
      education: { "Sem instrução e fundamental incompleto": "No schooling or incomplete primary", "Fundamental completo e médio incompleto": "Primary", "Médio completo e superior incompleto": "Secondary", "Superior completo": "University degree" },
    },
  },
  "el-salvador": {
    dataset: dataset("El-Salvador"), split: "train", total: 148_000, keep: 3000, state: "department", district: "municipality", zone: "area", language: "languages_spoken",
    translate: {
      sex: { Masculino: "Male", Femenino: "Female" }, zone: { urbano: "Urban", rural: "Rural" },
      maritalStatus: { divorciado: "Divorced", separado: "Separated", viudo: "Widowed", casado: "Married", soltero: "Single", union_libre: "Living with partner" },
      education: { ninguno: "No schooling", primaria: "Primary", secundaria: "Lower secondary", bachillerato: "Upper secondary", tecnico: "Technical", universitario: "University", posgrado: "Postgraduate" },
      language: { español: "Spanish", "español e inglés": "Spanish and English", "español y otro idioma": "Spanish and another language", "lengua indígena (náhuat, lenca o cacaopera)": "Indigenous language", "español y lengua indígena (náhuat, lenca o cacaopera)": "Spanish and an indigenous language", "lengua de señas salvadoreña (LESSA)": "Salvadoran sign language" },
    },
  },
  vietnam: {
    dataset: dataset("Vietnam"), split: "train", total: MILLION, keep: 3000, state: "region", zone: "zone",
    translate: {
      sex: { Nam: "Male", Nữ: "Female" }, zone: { "Đô Thị": "Urban", "Nông Thôn": "Rural" },
      maritalStatus: { "Đã kết hôn": "Married", "Ly hôn": "Divorced", "Độc thân": "Single", Góa: "Widowed" },
      education: { "Không có học vấn": "No schooling", "Tiểu học": "Primary", "Trung học cơ sở": "Lower secondary", "Trung học phổ thông": "Upper secondary", "Trung cấp / Cao đẳng": "Vocational or college", "Đại học": "University", "Sau đại học": "Postgraduate" },
      state: { "Đồng bằng sông Hồng": "Red River Delta", "Đông Nam Bộ": "Southeast", "Tây Nguyên": "Central Highlands", "Trung du và miền núi phía Bắc": "Northern Midlands and Mountains", "Bắc Trung Bộ và Duyên hải miền Trung": "North Central and Central Coast", "Đồng bằng sông Cửu Long": "Mekong Delta" },
    },
  },
  india: { dataset: dataset("India"), split: "en_IN", total: MILLION, keep: 10_000, blocks: 105, state: "state", district: "district", zone: "zone", language: "first_language", translate: { sex: EN } },
};
