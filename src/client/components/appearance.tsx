import { ChevronDown, Monitor, Moon, Sun } from "lucide-react";
import { themeStyles, useTheme, type ThemeStyle } from "../hooks/use-theme";
import { Button } from "./ui/button";

export function Appearance() {
  const { theme, setTheme, style, setStyle } = useTheme();

  return (
    <section className="appearance-settings" aria-label="Appearance">
      <div className="flex items-center justify-between">
        <h2 className="text-xs text-muted-foreground">Appearance</h2>
        <div
          className="flex rounded-lg border p-0.5"
          role="group"
          aria-label="Theme mode"
        >
          {(
            [
              ["light", Sun],
              ["dark", Moon],
              ["system", Monitor],
            ] as const
          ).map(([value, Icon]) => (
            <Button
              key={value}
              aria-label={`${value} theme`}
              aria-pressed={theme === value}
              title={`${value} theme`}
              variant={theme === value ? "secondary" : "ghost"}
              size="icon"
              className="size-7"
              onClick={() => setTheme(value)}
            >
              <Icon className="!size-3.5" />
            </Button>
          ))}
        </div>
      </div>
      <div className="theme-style">
        <label htmlFor="theme-style">Style</label>
        <div className="theme-style-control">
          <span className="theme-swatch" aria-hidden="true" />
          <select
            id="theme-style"
            aria-label="Theme style"
            value={style}
            onChange={(event) => setStyle(event.target.value as ThemeStyle)}
          >
            {themeStyles.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}
