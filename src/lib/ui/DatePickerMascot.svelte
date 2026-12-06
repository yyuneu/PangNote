<!--
  날짜 선택기의 고양이와 달력이다. 저장소 소유자가 준 마스코트 에셋(210×145)을 그대로 옮겼다.
  달력과 반짝임의 색은 테마의 강조색에서 만들고, 고양이의 색은 에셋의 고정색이다.
  고양이의 아래쪽은 턱(바탕과 같은 색의 면) 뒤로 숨고 앞발만 턱 위에 올라온다.
  턱의 색은 부모의 `--pn-soft-card`를 쓴다.
-->
<script lang="ts">
  // 받는 값이 없는 그림이다. 색은 부모의 CSS 변수에서 온다.
</script>

<svg class="mascot" viewBox="-16 0 256 143" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="dp-ledge-edge" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" class="edge-fade" />
      <stop offset="0.18" class="edge" />
      <stop offset="0.82" class="edge" />
      <stop offset="1" class="edge-fade" />
    </linearGradient>
  </defs>

  <g class="rise">
    <g transform="rotate(13 165 62)">
      <rect class="sheet" x="136" y="26" width="58" height="83" rx="7" stroke-width="1.7" />
      <path class="rings" d="M148 23v11 M165 23v11 M182 23v11" fill="none" stroke-width="4.7" stroke-linecap="round" />
      <path class="heart" d="M165 77C161 73 153 67 153 61C153 54 161 51 165 58C170 51 178 54 178 61C178 67 169 74 165 77Z" />
    </g>
    <g stroke-linecap="round" stroke-linejoin="round">
      <path
        d="M38 115C28 108 26 94 32 80C36 72 42 66 48 62C49 52 53 38 60 35C67 31 77 42 83 49C92 47 100 47 107 50C115 41 124 34 130 38C136 42 139 55 139 64C149 73 155 85 153 97C152 107 145 114 134 118C114 126 59 126 38 115Z"
        fill="#FFFCF8"
        stroke="#BBA7C8"
        stroke-width="3.2"
      />
      <ellipse cx="56" cy="96" rx="8.2" ry="4.5" fill="#F4D3DF" />
      <ellipse cx="128" cy="96" rx="8.2" ry="4.5" fill="#F4D3DF" />
      <path
        d="M67 87Q73 80 79 87 M105 87Q111 80 117 87 M86 93Q89 99 93 94Q97 99 100 93"
        fill="none"
        stroke="#A58BB9"
        stroke-width="3.2"
      />
    </g>
  </g>

  <!-- 턱이다. 고양이의 몸과 달력의 아래를 가린다. 윗선은 양 끝으로 갈수록 옅어진다. -->
  <path class="ledge" d="M-16 128Q-8 119 8 119L216 119Q232 119 240 128L240 143L-16 143Z" />
  <path class="ledge-edge" d="M-16 128Q-8 119 8 119L216 119Q232 119 240 128" fill="none" stroke-width="2" />

  <g class="rise paws">
    <path
      d="M48 120C46 114 51 109 58 109C66 109 71 114 68 120C66 125 50 125 48 120Z M114 120C111 114 116 109 124 109C131 109 137 114 134 120C131 125 116 125 114 120Z"
      fill="#FFFCF8"
      stroke="#BBA7C8"
      stroke-width="3.1"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </g>

  <g class="rays" fill="none" stroke-width="3.8" stroke-linecap="round">
    <path d="M24 53L15 49 M30 44L23 36 M40 40L37 30" />
  </g>
</svg>

<style>
  .mascot {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }

  /* 에셋의 기본값(라벤더)은 강조색 #9b7edb에서 이 비율로 만든 색과 거의 같다. */
  .sheet {
    fill: color-mix(in srgb, var(--pn-accent) 34%, var(--pn-surface));
    stroke: color-mix(in srgb, var(--pn-accent) 52%, var(--pn-surface));
  }

  .rings {
    stroke: color-mix(in srgb, var(--pn-accent) 64%, var(--pn-surface));
  }

  .heart {
    fill: color-mix(in srgb, var(--pn-surface) 94%, var(--pn-accent));
  }

  .rays {
    stroke: color-mix(in srgb, var(--pn-accent) 64%, var(--pn-surface));
  }

  .ledge {
    fill: var(--pn-soft-card, var(--pn-surface));
  }

  .ledge-edge {
    stroke: url(#dp-ledge-edge);
  }

  .edge {
    stop-color: color-mix(in srgb, var(--pn-accent) 22%, var(--pn-surface));
  }

  .edge-fade {
    stop-color: color-mix(in srgb, var(--pn-accent) 22%, var(--pn-surface));
    stop-opacity: 0;
  }

  /* 열리면 고양이가 턱 뒤에서 고개를 내밀고, 반짝임이 뒤따른다. */
  .rise {
    animation: peek 560ms var(--pn-ease-spring) 90ms backwards;
  }

  .paws {
    animation-delay: 150ms;
  }

  .rays {
    transform-box: fill-box;
    transform-origin: 100% 100%;
    animation: twinkle 520ms var(--pn-ease-spring) 320ms backwards;
  }

  @keyframes peek {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
  }

  @keyframes twinkle {
    from {
      opacity: 0;
      transform: scale(0.4);
    }
  }
</style>
