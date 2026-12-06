// Demo category peers by country, used only until AI returns peers for the profile.
const catalogs = {
  NP: {
    'Fashion': ['Caliber Shoes','Mheecha','Goldstar Shoes','KASA','Sonam Gear'],
    'Fitness & Wellness': ['Gymkhana Muay Thai','Avata Wellness Center','Platinum Fitness Club','The Pump'],
    'Family & Parenting': ['Kids Kart Nepal','Baby Tree Nepal','Baby Pasal'],
    'Home & Garden': ['Nepal Decor','Ashley Furniture Nepal','Index Furniture Nepal','Furniture Land Nepal'],
    'Lifestyle': ['Mheecha','Sonam Gear','Urban Yeti','Goldstar Shoes'],
    'Technology': ['Hukut','Oliz Store','EvoStore','ITTI'],
    'Food & Beverage': ['Himalayan Java','Red Mud Coffee','Himalayan French Cheese','Dalle']
  },
  US: {
    'Food & Beverage': ['Starbucks','Dunkin','Dutch Bros','Peet\'s Coffee','Tim Hortons','Caribou Coffee','Blue Bottle Coffee','Philz Coffee','Scooter\'s Coffee','Black Rifle Coffee'],
    'Food & Cooking': ['Panera Bread','Krispy Kreme','Pret A Manger','Einstein Bros','Nespresso','Keurig','La Colombe','Stumptown Coffee'],
    'Fitness & Wellness': ['Planet Fitness','Orangetheory','Peloton','Equinox','Crunch Fitness','F45 Training','Smoothie King','Celsius'],
    'Health & Wellness': ['Smoothie King','Tropical Smoothie Cafe','Jamba','Celsius','Olipop','Poppi','Vital Proteins','Athletic Brewing'],
    'Lifestyle': ['Starbucks','Dutch Bros','Stanley','Yeti','Blue Bottle Coffee','Lululemon']
  }
};
const countries = {NP:'NP',NEPAL:'NP',US:'US',USA:'US','UNITED STATES':'US'};

export function catalogPeers(topic,country) {
  const catalog = catalogs[countries[country?.trim().toUpperCase()]] || {};
  return catalog[Object.keys(catalog).find(key=>key.toLowerCase()===topic.trim().toLowerCase())] || [];
}

export function demoPeers(profile) {
  const peers=[];
  for (const topic of profile.topics || []) {
    for (const competitor of catalogPeers(topic,profile.country)) {
      if (competitor.toLowerCase()!==profile.name?.trim().toLowerCase()) peers.push({topic,competitor});
    }
  }
  return peers;
}
