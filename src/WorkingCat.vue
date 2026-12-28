<template>
  <svg class="working-cat" width="27" height="24" viewBox="0 0 36 32" aria-hidden="true">
    <g class="kitten">
      <path
        fill="#b79af5"
        stroke="#7d62bf"
        stroke-width="1.25"
        stroke-linejoin="round"
        d="M4 12Q3 6 5 2.6Q6.4.4 13 5.4Q18 4 23 5.4Q29.6.4 31 2.6Q33 6 32 12C38 23 29.2 26 18 26S-2 23 4 12Z"
      />
      <path
        fill="#ffb2bf"
        d="M6.2 10Q5.7 6.8 6.6 4.8Q8.3 5.1 10.4 7ZM29.8 10Q30.3 6.8 29.4 4.8Q27.7 5.1 25.6 7Z"
      />
      <path
        fill="#d5bcff"
        d="M4.5 16C6.3 9.5 11 6.1 18 6.1S29.7 9.5 31.5 16Q28 12 23 13C19 14.2 17 14.2 13 13Q8 12 4.5 16"
      />
      <path fill="#ffabb7" d="M5 18a3 1.8 0 1 0 6 0a3 1.8 0 1 0-6 0M25 18a3 1.8 0 1 0 6 0a3 1.8 0 1 0-6 0" />
      <g class="eyes" fill="#291c46">
        <ellipse cx="11.5" cy="14.6" rx="2.45" ry="2.85" />
        <ellipse cx="24.5" cy="14.6" rx="2.45" ry="2.85" />
        <circle cx="12.1" cy="13.6" r=".85" fill="white" />
        <circle cx="25.1" cy="13.6" r=".85" fill="white" />
      </g>
      <path
        d="M15 17q1 2.7 3 0q2 2.7 3 0"
        stroke="#382357"
        stroke-width="1.55"
        stroke-linecap="round"
        fill="none"
      />
    </g>
    <rect x="2" y="24" width="32" height="6.5" rx="3" fill="#397ee4" />
    <rect x="2" y="23" width="32" height="5" rx="2.5" fill="#65d9ff" />
    <g fill="#fff3fa" stroke="#8970cb" stroke-width="1.2">
      <rect class="paw left" x="6" y="20" width="10" height="7" rx="3.5" />
      <rect class="paw right" x="20" y="20" width="10" height="7" rx="3.5" />
    </g>
  </svg>
</template>

<style scoped>
.working-cat {
  flex: none;
  --typing: 660ms;
}
.paw {
  animation: tap var(--typing) ease-in-out infinite;
}
.right {
  animation-delay: calc(var(--typing) / -2);
}
.kitten {
  animation: nod calc(var(--typing) * 2) ease-in-out infinite;
}
.eyes {
  transform-origin: 18px 14.6px;
  animation: blink 3.6s ease-in-out infinite;
}
@keyframes tap {
  0%,
  55%,
  100% {
    transform: translateY(0);
  }
  27% {
    transform: translateY(-3.2px);
  }
}
@keyframes nod {
  50% {
    transform: translateY(1.35px);
  }
}
@keyframes blink {
  0%,
  85%,
  92%,
  100% {
    transform: scaleY(1);
  }
  88.5% {
    transform: scaleY(0.12);
  }
}
html[data-motion='reduced'] .working-cat {
  --typing: 1.25s;
}
html:not([data-motion='on']) .kitten,
html:not([data-motion='on']) .eyes {
  animation: none;
}
</style>
