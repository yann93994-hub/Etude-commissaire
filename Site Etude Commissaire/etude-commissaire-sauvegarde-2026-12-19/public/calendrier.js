/**
 * Module Calendrier de réservation pour le widget d'assistance.
 *
 * Utilisation :
 * creerCalendrier(element, { places, onChoix })
 * - element : Élement HTML conteneur où afficher le calendrier.
 * - places : Objet { "AAAA-MM-JJ": nombreDeRdvPris }
 * - onChoix : Callback appelé lors de la sélection d'une date (format YYYY-MM-DD)
 */
function creerCalendrier(container, options) {
  if (!container) return;
  const places = options.places || {};
  const onChoix = options.onChoix || function () {};

  container.innerHTML = '';

  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth(); // 0-11

  const monthNames = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
  ];

  const header = document.createElement('div');
  header.className = 'cal-nav';
  header.style.display = 'flex';
  header.style.justifyContent = 'space-between';
  header.style.alignItems = 'center';
  header.style.marginBottom = '10px';

  const title = document.createElement('span');
  title.style.fontWeight = 'bold';
  title.style.fontSize = '15px';
  title.textContent = `${monthNames[currentMonth]} ${currentYear}`;
  header.appendChild(title);
  container.appendChild(header);

  const weekDays = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  const weekHead = document.createElement('div');
  weekHead.className = 'cal-head';
  weekHead.style.display = 'grid';
  weekHead.style.gridTemplateColumns = 'repeat(7, 1fr)';
  weekHead.style.textAlign = 'center';
  weekHead.style.fontWeight = 'bold';
  weekHead.style.marginBottom = '6px';
  weekHead.style.fontSize = '12px';

  weekDays.forEach(day => {
    const s = document.createElement('span');
    s.textContent = day;
    weekHead.appendChild(s);
  });
  container.appendChild(weekHead);

  const grid = document.createElement('div');
  grid.className = 'cal';
  grid.style.display = 'grid';
  grid.style.gridTemplateColumns = 'repeat(7, 1fr)';
  grid.style.gap = '4px';

  const firstDayOfMonth = new Date(Date.UTC(currentYear, currentMonth, 1));
  const startingDay = (firstDayOfMonth.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 0)).getUTCDate();

  for (let i = 0; i < startingDay; i++) {
    const emptySpan = document.createElement('span');
    emptySpan.className = 'empty';
    grid.appendChild(emptySpan);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dayStr = String(day).padStart(2, '0');
    const monthStr = String(currentMonth + 1).padStart(2, '0');
    const dateFormatted = `${currentYear}-${monthStr}-${dayStr}`;

    const dateObj = new Date(Date.UTC(currentYear, currentMonth, day));
    const dayOfWeek = dateObj.getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    const rdvPris = places[dateFormatted] || 0;
    const maxPlaces = 10;
    const isFull = rdvPris >= maxPlaces;

    const todayStr = new Date().toISOString().slice(0, 10);
    const isPast = dateFormatted <= todayStr;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = day;
    btn.dataset.date = dateFormatted;
    btn.style.padding = '6px 2px';
    btn.style.border = '1px solid #ccc';
    btn.style.borderRadius = '4px';
    btn.style.cursor = 'pointer';
    btn.style.fontSize = '12px';

    if (isPast || isWeekend || isFull) {
      btn.disabled = true;
      btn.style.opacity = '0.5';
      btn.style.cursor = 'not-allowed';
      if (isFull) {
        btn.classList.add('full');
        btn.style.background = '#fcd34d';
      } else {
        btn.classList.add('closed');
        btn.style.background = '#e5e7eb';
      }
    } else {
      btn.classList.add('open');
      btn.style.background = '#d1fae5';
      btn.addEventListener('click', function () {
        grid.querySelectorAll('button').forEach(b => b.style.border = '1px solid #ccc');
        btn.style.border = '2px solid #1a2b49';
        onChoix(dateFormatted);
      });
    }

    grid.appendChild(btn);
  }

  container.appendChild(grid);
}
