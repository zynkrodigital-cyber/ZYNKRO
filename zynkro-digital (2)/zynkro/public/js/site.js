'use strict';
const burger = document.querySelector('.burger');
burger?.addEventListener('click', () => {
  const open = document.getElementById('nav').classList.toggle('open');
  burger.setAttribute('aria-expanded', open);
});
