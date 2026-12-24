'use strict';
/* Icons come from the react-icons package (Font Awesome + Flat Color sets), rendered once to SVG strings.
   An official brand file placed at public/brand-icons/<name>.svg overrides the library icon. */
const fs = require('fs');
const path = require('path');
const NAMES = {
  whatsapp: 'FaWhatsapp', instagram: 'FaInstagram', facebook: 'FaFacebook', youtube: 'FaYoutube', linkedin: 'FaLinkedin', google: 'fc:FcGoogle',
  phone: 'FaPhone', contacts: 'FaAddressBook', email: 'FaEnvelope', address: 'FaLocationDot', directions: 'FaDiamondTurnRight', website: 'FaGlobe',
  share: 'FaShareNodes', photos: 'FaPhotoFilm', gallery: 'FaImages', products: 'FaBoxOpen', menu: 'FaBookOpen', link: 'FaLink', hours: 'FaClock',
  wifi: 'FaWifi', sudoku: 'FaTableCells', custom: 'FaStar', verified: 'FaCircleCheck', nfc: 'FaNfcSymbol',
  shop: 'FaStore', hospital: 'FaHospital', clinic: 'FaHouseMedical', doctor: 'FaUserDoctor', pharmacy: 'FaPills', restaurant: 'FaUtensils',
  cafe: 'FaMugHot', hotel: 'FaHotel', mall: 'FaBagShopping', grocery: 'FaBasketShopping', bakery: 'FaCakeCandles', salon: 'FaScissors',
  school: 'FaSchool', college: 'FaGraduationCap', office: 'FaBuilding', factory: 'FaIndustry', gym: 'FaDumbbell', automobile: 'FaCarSide',
  realestate: 'FaHouseChimney', travel: 'FaPlaneDeparture',
};
const CATEGORIES = ['shop', 'hospital', 'clinic', 'doctor', 'pharmacy', 'restaurant', 'cafe', 'hotel', 'mall', 'grocery', 'bakery', 'salon', 'school', 'college', 'office', 'factory', 'gym', 'automobile', 'realestate', 'travel'];
let cache;
function icons(root) {
  if (cache) return cache;
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const sets = { fa: require('react-icons/fa6'), fc: require('react-icons/fc') };
  cache = {};
  for (const [name, spec] of Object.entries(NAMES)) {
    const [set, comp] = spec.includes(':') ? spec.split(':') : ['fa', spec];
    const file = path.join(root, 'public', 'brand-icons', `${name}.svg`);
    let svg = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : renderToStaticMarkup(React.createElement(sets[set][comp] || sets.fa.FaLink));
    const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1] || '0 0 512 512';
    const body = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    cache[name] = { viewBox, body };
  }
  return cache;
}
/* Inline SVG for server-rendered pages. */
function icon(root, name, cls = 'ic') {
  const i = icons(root)[name] || icons(root).link;
  return `<svg class="${cls} ic-${name}" viewBox="${i.viewBox}" fill="currentColor" aria-hidden="true">${i.body}</svg>`;
}
module.exports = { icons, icon, CATEGORIES };
