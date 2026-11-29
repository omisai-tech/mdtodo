import { useLayoutEffect } from "react";
import { usePreference } from "./use-preference";

export const themeStyles = [
  { value: "sage", label: "Sage" },
  { value: "slate", label: "Slate" },
  { value: "ocean", label: "Ocean" },
  { value: "violet", label: "Violet" },
  { value: "sand", label: "Sand" },
] as const;
export type ThemeStyle = (typeof themeStyles)[number]["value"];
const styleValues = themeStyles.map((style) => style.value);

function previousStyle(theme: "light" | "dark" | "system"): ThemeStyle {
  try {
    const dark =
      theme === "dark" ||
      (theme === "system" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    const saved = localStorage.getItem(
      dark ? "mdtodo.theme.dark" : "mdtodo.theme.light",
    );
    return styleValues.find((style) => style === saved) ?? "sage";
  } catch {
    return "sage";
  }
}

export function useTheme() {
  const [theme, setTheme] = usePreference("mdtodo.theme", "system", [
    "light",
    "dark",
    "system",
  ] as const);
  const [style, setStyle] = usePreference(
    "mdtodo.theme.style",
    previousStyle(theme),
    styleValues,
  );

  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.dataset.theme = style;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme, style]);

  return { theme, setTheme, style, setStyle };
}
