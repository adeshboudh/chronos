import { useUi } from "../stores/ui";
import "./ThemeToggle.css";

const CLOUD_PATH =
  "M 415 53 C 415 77.187 398.798 97.59 376.654 103.948" +
  " C 379.45 110.401 381 117.52 381 125 C 381 154.271 357.271 178 328 178" +
  " C 314.762 178 302.657 173.146 293.368 165.121 C 290.009 183.815 273.661 198 254 198" +
  " C 240.826 198 229.14 191.632 221.852 181.805 C 216.478 184.49 210.415 186 204 186" +
  " C 199.03 186 194.271 185.093 189.88 183.437 C 185.639 200.974 169.841 214 151 214" +
  " C 137.489 214 125.543 207.301 118.301 197.044 C 112.578 200.202 105.999 202 99 202" +
  " C 82.355 202 68.085 191.834 62.06 177.372 C 55.737 181.561 48.153 184 40 184" +
  " C 17.909 184 0 166.091 0 144 C 0 121.909 17.909 104 40 104" +
  " C 56.645 104 70.915 114.166 76.94 128.628 C 83.263 124.439 90.847 122 99 122" +
  " C 112.511 122 124.457 128.699 131.699 138.956 C 137.422 135.798 144.001 134 151 134" +
  " C 155.97 134 160.729 134.907 165.12 136.563 C 169.361 119.026 185.159 106 204 106" +
  " C 217.174 106 228.86 112.368 236.148 122.195 C 241.522 119.51 247.585 118 254 118" +
  " C 261.707 118 268.904 120.179 275.01 123.956 C 275.469 100.227 291.522 80.318 313.346 74.052" +
  " C 310.55 67.599 309 60.48 309 53 C 309 23.729 332.729 0 362 0 C 391.271 0 415 23.729 415 53 Z";

const STAR_PATH =
  "M 5.309 5.424 C 3.853 6.946 2.084 7.756 0 7.856 C 2.084 7.955 3.853 8.765 5.309 10.303" +
  " C 6.764 11.825 7.492 13.644 7.492 15.744 C 7.492 14.355 7.822 13.082 8.484 11.891" +
  " C 9.162 10.7 10.072 9.741 11.213 9.03 C 12.37 8.302 13.627 7.922 15 7.856" +
  " C 12.9 7.74 11.13 6.946 9.675 5.424 C 8.219 3.903 7.492 2.1 7.492 0" +
  " C 7.492 2.1 6.764 3.903 5.309 5.424 Z";

// [x, y, size, twinkle-delay-s]
const STARS: [number, number, number, number][] = [
  [8, 46, 15, 0], [44, 8, 12, 1.1], [72, 58, 16, 0.5], [104, 18, 11, 1.7],
  [132, 64, 13, 0.3], [20, 96, 10, 2.1], [92, 98, 14, 0.9], [146, 12, 9, 1.4], [58, 80, 11, 2.4],
];

function Clouds() {
  return (
    <svg viewBox="0 0 415 214" fill="none">
      <path fill="currentColor" fillRule="evenodd" d={CLOUD_PATH} />
    </svg>
  );
}

export function ThemeToggle() {
  const theme = useUi((s) => s.theme);
  const toggleTheme = useUi((s) => s.toggleTheme);
  const dark = theme === "dark";

  return (
    <button
      className="tt-toggle"
      onClick={toggleTheme}
      role="switch"
      aria-checked={dark}
      aria-label="Toggle dark mode"
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
    >
      <div className="tt-rays">
        <span /><span /><span />
      </div>
      <div className="tt-clouds tt-clouds-back"><Clouds /></div>
      <div className="tt-clouds tt-clouds-front"><Clouds /></div>
      <div className="tt-stars">
        {STARS.map(([x, y, s, d], i) => (
          <i
            key={i}
            style={{ left: x, top: y, width: s, height: s * 1.05, animationDelay: `${d}s` }}
          >
            <svg viewBox="0 0 15 15.744">
              <path fill="currentColor" d={STAR_PATH} />
            </svg>
          </i>
        ))}
      </div>
      <div className="tt-thumb">
        <div className="tt-face tt-sun" />
        <div className="tt-face tt-moon">
          <span className="tt-spot" />
          <span className="tt-spot" />
          <span className="tt-spot" />
        </div>
      </div>
    </button>
  );
}
