// The HubSpot private app token lacks the crm.objects.owners.read scope, so
// owner IDs are mapped to names here. Snapshot pulled from HubSpot owners on
// 2026-11-30. [ownerId, name, isActive]
const OWNERS: [string, string, boolean][] = [
  ["7259155", "Roman Remez", false], ["7955338", "Gleb Krahotkin", true], ["31648217", "Katie Hughes", true],
  ["35700381", "Wing Poon", false], ["37221030", "Valerie Alfimova", false], ["38358143", "Pavel Savinskiy", true],
  ["38358331", "Tanya Kovalevskaya", false], ["38358332", "Katia Kupidonova", false], ["38406410", "Sergey Baranov", true],
  ["38674037", "Sergei Melkomukov", false], ["38674068", "Karina Shakh", true], ["38809192", "Dmitriy Usakov", false],
  ["38873105", "Alexander Pleshkan", false], ["38911655", "Ilya Borisov", true], ["39240278", "Artem Bashutin", false],
  ["39417688", "Tanya Moroz", true], ["39587402", "Xue Wang", false], ["39590620", "Yurii Ivanovskyi", false],
  ["39656885", "Nadya Tuleyko", false], ["39656945", "Kirill Illarionov", false], ["39811040", "Pavel Golubev", true],
  ["39901761", "Alexander Petrov", false], ["39986712", "Denisa Lattenbergova", false], ["39988548", "Danil Kislinskiy", false],
  ["39988755", "Diana Bogdanova", true], ["39988756", "Michael McPhee", true], ["39988787", "Scott Cruickshank", false],
  ["39988796", "Iliya Borisov", true], ["39988797", "Ilya Shpota", false], ["39988798", "Parm Gill", false],
  ["39988799", "Elena Seletskaya", false], ["39988800", "Feng Xue", true], ["40368650", "Tomiris Zhol", false],
  ["40399814", "Alberto Nutricati", true], ["40402062", "Fernando Granata", false], ["40809915", "Anna Kolyada", false],
  ["40904056", "Alexander Ignatov", false], ["40904057", "Egor Klepikov", false], ["40904061", "Roman Shakhanov", false],
  ["40904063", "Yaroslav Dyakov", false], ["40904094", "Dasha Yanachkina", false], ["40904161", "Yuri Melsitov", false],
  ["40904164", "Aleksandr Fisenko", false], ["40904166", "Andrey Kornienko", false], ["40904170", "Gaetan Pauchet", true],
  ["40904176", "Konstantin Manzuk", true], ["41047954", "Alexandr Zhitlukhin", true], ["41108647", "Evgeny Garlukovich", true],
  ["42045645", "Valeria Pozniak", false], ["42306399", "Mike Tkal", false], ["42306400", "Joel Chang", true],
  ["42478434", "Jeanne Rabtsevich", false], ["42478485", "Artem Grushin", false], ["46105653", "Andres Pena", false],
  ["46380980", "Marc Llobet", false], ["47470845", "Aleksey Alekhine", true], ["49458237", "Ilya Mazuruk", false],
  ["49876314", "Alex Kozhura", false], ["49932100", "Alexey Nalivaiko", false], ["50014561", "Adrienne Powell", true],
  ["50128746", "Liza Kandukhovich", false], ["50386769", "Ian Matthews", true], ["50547635", "Nastya Sokolova", false],
  ["50881117", "Lidiia Galkina", false], ["50920047", "Lidiia Galkina", false], ["51464268", "Danielle Lefczik", false],
  ["51583122", "Aleksandr Nikolaev", false], ["51737729", "Petr Polyakov", false], ["57335568", "Andrii Ivanovskyi", true],
  ["60895592", "Alexandra Molchan", true], ["64757937", "Randy Barenscott", true], ["65069129", "Kristina Bobrikova", false],
  ["67930120", "Jason Santillano", false], ["68409255", "Jason Santillano", false], ["74642968", "Mariia Moskvina", true],
  ["76621365", "Ivan Khorev", true], ["76627585", "Kiki Gavriilidou", false], ["76869427", "Mikita Kamzeyeu", false],
  ["77254262", "Rachel Rachel", false], ["77254273", "Kiki Kiki", false], ["77496081", "Vika Huz", false],
  ["77600436", "Konstantin Elizarov", true], ["78417613", "Mari Bower", true], ["78460025", "Michele di Mauro", false],
  ["78644393", "Alexandr Sikorsky", false], ["79137676", "Lance Blick", true], ["79719191", "Alexandr Babich", true],
  ["79864250", "Elica Scetbon", true], ["79864304", "Anastasia Radek", true], ["79951827", "Burak Mavis", true],
  ["80000403", "Aleksei Gerasimov", false], ["80000596", "M L", false], ["80129543", "Ibragim Aliev", true],
  ["80247070", "Pavel Duniashev", false], ["80247323", "Emma Ding", true], ["80388749", "Eduard Malkhasyan", true],
  ["80559236", "Dmitrii Rodionov", true], ["81497252", "Michael Lotfy", true], ["81653980", "Viktor Trykolenko", true],
  ["82081648", "Mykhailo Kukharskyi", true], ["82165701", "Vitali Stukau", true], ["82165777", "Yulia Yarosh", false],
  ["82165798", "Samat Kurmanov", true], ["82210312", "Ian Rooney", true], ["82794563", "Grigorii Nevskii", true],
  ["82794586", "Anton Nikifarau", true], ["83017738", "Dock Kim", false], ["83252633", "Iñaki Puigdollers", false],
  ["83394953", "Sindhu Yasa", true], ["83620619", "Anton Balaev", false], ["83907250", "Adnana Hujdur", true],
  ["84281158", "Baptiste Poirier", false], ["84363939", "Andrew Bulik", true], ["84364171", "Hierman Pelekh", true],
  ["84655767", "Yuliia Kunytska", true], ["84820138", "Zakhar Puplikau", true], ["85030065", "Dheeraj Rai", false],
  ["85091495", "Robertas Gircys", true], ["85270822", "Maria Plendukova", true], ["85274181", "Vlada Kryzhanivska", true],
  ["85436841", "Sergei Bashkirtsev", false], ["85618920", "Nathan Boyer", true], ["85641358", "Nathan Boyer", false],
  ["85672225", "Henry Wang", false], ["85920735", "Iaroslav Zhuravlev", false], ["86139445", "Aleksei Kvitinskii", false],
  ["86169789", "Kirill Khramkov", true], ["86638829", "Norayr Grigoryan", false], ["86978300", "Olivia Luan", true],
  ["86978311", "Charlene Zheng", true], ["87046080", "Alex Maljkovic", true], ["87072564", "Radu Stoia", true],
  ["87072617", "Valentino Agazzi", true], ["87397637", "Adnana Hujdur", false], ["87397638", "Yuliia Kunytska", false],
  ["87891232", "Iryna Peretiatko", true], ["88058580", "Jasmine Nunez", true], ["88064459", "Michelle Walter", false],
  ["89183813", "Olubukola Reis", true], ["89446654", "Michal Korzen", true], ["89529364", "Nikolay Rozanov", true],
  ["90221141", "Roman Rinchinov", true], ["90221207", "Fernando Granata", true], ["90324489", "Shayan Manouchehri Aminian", true],
  ["90720115", "Issa Isahakyan", false], ["90724365", "Huixin Tan", true], ["90889399", "Iurii Kotov", true],
  ["90931145", "Antoine Violet", true], ["91133237", "Dan Owens", true], ["91882615", "Brandon Salvador", true],
  ["92587845", "Olga Kipel", true], ["93596905", "Jade Graves", false], ["93649099", "Jade Graves", false],
  ["94935415", "Ana Carolina Breljak", true], ["95606730", "Ryan Christopher", true], ["95985164", "Self Serve", true],
  ["96743743", "Edward Laws", true], ["96761484", "Camille Labat", true], ["96950952", "Aleksandr Kolesnikov", false],
  ["98783745", "Guillermo Baurier", true], ["98995228", "Appodeal Payments", false], ["99205717", "Yuri Ignatev", true],
  ["99270924", "Abhishek Raju Pardeshi", true], ["99778745", "Adrienne Powell", true], ["100453910", "Siarhei Apanasovich", true],
  ["100939936", "Nazarov Nikita", false], ["100940949", "Nazarov Nikita", true], ["101274025", "Alex Cherniaev", true],
  ["101612809", "Alex Maljkovic", true], ["102052202", "Dmytrii Mamatiusupov", true], ["102147869", "Kristapor Raffi Giragosian", true],
  ["102304568", "Maxime Courier", true], ["103126165", "Inman Breaux", false], ["105190951", "Oli Lee", false],
  ["126848020", "Oleg Sokolan", false], ["140377898", "Kinga Kruzmanowska", false], ["168396462", "Diana Sulzhenko", false],
  ["168396603", "Nik Ershov", false], ["174119958", "Sasha Karalchuk", false], ["177347144", "Max Haroshka", false],
  ["177347149", "Anastasia Kalugina", true], ["179683705", "Nikita Kulagin", false], ["179683706", "Karina Yamalova", false],
  ["179683707", "Stas Rozen", false], ["187673939", "Herman Krahotkin", true], ["193891074", "Anton Kochenevsky", false],
  ["193892489", "Ksenia Clicks", false], ["193892490", "Kristina Kudryavtseva", false], ["196206389", "Zviad Sakhvadze", false],
  ["201138076", "Ekaterina Biryukova", false], ["203129761", "Ekaterina Biryukova", false], ["207651225", "Tech Support", false],
  ["211638584", "Patricia Weil", false], ["211714207", "Kirill Hreski", false], ["223935003", "Vladimir Khrolovich", true],
  ["225712039", "Ahmet Genc", false], ["237587296", "Melisa Kindelan", false], ["265284711", "Ilia Borovinskii", false],
  ["268131459", "Alexandr Popov", false], ["279880262", "Mikhail Vaskovskiy", false], ["281964572", "Evgenia Lisovskaya", false],
  ["289703608", "Tatiana Mirina", false], ["290704441", "Yakov Kozarez", true], ["294540206", "Alexander Popov", false],
  ["323115585", "Olga Petriakova", false], ["348471369", "Charlie Dalton", false], ["354393665", "Alexander Petrov", true],
  ["371330626", "Tatiana Makarevskaia", false], ["372125010", "Charlie Dalton", false], ["378483251", "Steven Myslinski", false],
  ["381191537", "Max Haroshka", false], ["385623335", "Paul Childs", false], ["396805693", "Tatiana M", false],
  ["416245839", "Jon Walsh", false], ["425233719", "Pavel Dunyashev", false], ["425233798", "Celine Tran", false],
  ["439554963", "Victoria Huz", false], ["461392255", "David Cisek", false], ["503463694", "George Tokarenko", true],
  ["507839831", "Herman Khodyrev", false], ["515692693", "Berta Moreno", true], ["521882704", "Konstantin Ilchenko", false],
  ["536322468", "Roman Romanov", false], ["546855086", "Nikita Savransky", false], ["550295858", "Roman Maliushkin", false],
  ["552485520", "Emmet Geaney", false], ["596269462", "Chris Blight", false], ["602917486", "Elena Nefedova", true],
  ["611668774", "Paul Childs", true], ["612548952", "Paul Childs", false], ["619891098", "Darrell Walters", false],
  ["636835440", "Matthew Halliday", false], ["680008410", "Alexei Shevnin", false], ["680072706", "Veronika Yastrebova", false],
  ["687225675", "Christian Myers", false], ["714943321", "Vika H", false], ["729231982", "Vasyl Plesiuk", true],
  ["729232794", "Rachel Lu", true], ["833742258", "New Breed Admin", false], ["1031479275", "Daniyal Ahmad", true],
  ["1041525473", "Natan Cohen", true], ["1068171790", "Ekaterina Saveleva", false], ["1140192323", "Kyle Ivins", false],
  ["1149187049", "Anton Proskurnin", false], ["1160435034", "Rosa Ru", true], ["1200140560", "Dmytro Chubin", true],
  ["1257516312", "Jon Woods", false], ["1308180289", "Tariro M", false], ["1372167994", "Daniel Rysan", true],
  ["1442444966", "System System", false], ["1577708462", "Aleksandr Demenko", true], ["1584618354", "Mark Fruehan", true],
  ["1595937861", "Support Bidmachine", true], ["1669135875", "Prosper Okechukwu", false], ["1696970729", "Vlad Gurgov", false],
  ["1753006656", "Jani Vrancsik", false], ["1796665108", "Nicole Zoquier", false], ["1881503969", "Kanstantsin Shuryhin", false],
  ["1916053195", "Maksim Roi", false], ["1924360861", "David Dyer", true], ["1975470289", "Ben Robin", false],
  ["1995366628", "Olga Kolesnikovich", true],
]

// IDs the MQL page has always used (kept as-is so that page doesn't change).
const LEGACY: Record<string, string> = {
  "9728358":  "Joel Chang",
  "18768155": "Randy Barenscott",
  "63973247": "Rachel Lu",
  "73143157": "Rosa Ru",
  "61862887": "Paul Childs",
}

export const HUBSPOT_OWNER_NAMES: Record<string, string> = {
  ...Object.fromEntries(OWNERS.map(([id, name]) => [id, name])),
  ...LEGACY,
}

const INACTIVE = new Set(OWNERS.filter(([, , active]) => !active).map(([id]) => id))

export const HUBSPOT_PORTAL_ID = "5606823"

export function hubspotOwnerName(id: string | null | undefined): string | null {
  if (!id) return null
  return HUBSPOT_OWNER_NAMES[id] ?? `Owner ${id}`
}

/** True when the owner has been deactivated in HubSpot (left the company). */
export function hubspotOwnerInactive(id: string | null | undefined): boolean {
  return !!id && INACTIVE.has(id)
}
