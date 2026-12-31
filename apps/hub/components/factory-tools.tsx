import { memo, useSyncExternalStore } from "react";

import { ToolGlyph } from "@/components/factory-glyphs";
import type { ToolGlyphName } from "@/components/factory-glyphs";
import { hub } from "@/components/factory-hub";
import { usePageKeys } from "@/components/use-page-keys";

/** Whether the names stand over the places, and whether what moves by itself is paused. */
export const useFloorChoices = () => {
  const { labelsPreference, motionPreference } = hub();

  const labels = useSyncExternalStore(
    labelsPreference.subscribe,
    labelsPreference.get,
    labelsPreference.getServer
  );

  const motion = useSyncExternalStore(
    motionPreference.subscribe,
    motionPreference.get,
    motionPreference.getServer
  );

  return { hasLabels: labels === "shown", isPaused: motion === "paused" };
};

const toggleLabels = () => {
  const { labelsPreference } = hub();

  labelsPreference.choose(
    labelsPreference.get() === "shown" ? "hidden" : "shown"
  );
};

const toggleMotion = () => {
  const { motionPreference } = hub();

  motionPreference.choose(
    motionPreference.get() === "moving" ? "paused" : "moving"
  );
};

interface ToolProps {
  fills?: boolean;
  glyph: ToolGlyphName;
  isOn?: boolean;
  label: string;
  onPress: () => void;
  shortcut: string;
}

const Tool = ({
  fills = false,
  glyph,
  isOn,
  label,
  onPress,
  shortcut,
}: ToolProps) => {
  const { Tip } = hub();
  const keyName = shortcut.toUpperCase();

  return (
    <Tip keys={[keyName]} label={label} side="top">
      <button
        aria-keyshortcuts={keyName}
        aria-label={label}
        className="factory-tool"
        data-fills={fills ? "" : undefined}
        data-on={isOn === true ? "" : undefined}
        onClick={onPress}
        type="button"
      >
        <ToolGlyph name={glyph} />
      </button>
    </Tip>
  );
};

interface FloorToolsProps {
  canFill: boolean;
  /** Whether a person who wants less motion has it still already, so that there is nothing to pause. */
  isStill: boolean;
  isTouring: boolean;
  onFill: () => void;
  /** Starts the tour or ends it, or null where there are not two places to go to. */
  onTour: (() => void) | null;
}

/** The floor's own tools, in one line at its foot. One that cannot work here is not there. */
export const FloorTools = memo(
  ({ canFill, isStill, isTouring, onFill, onTour }: FloorToolsProps) => {
    const { FACTORY_KEYS } = hub();
    const { hasLabels, isPaused } = useFloorChoices();

    const acts = new Map<string, () => void>([
      [FACTORY_KEYS.labels, toggleLabels],
      ...(isStill ? [] : [[FACTORY_KEYS.pause, toggleMotion] as const]),
      ...(canFill ? [[FACTORY_KEYS.screen, onFill] as const] : []),
    ]);

    usePageKeys((key) => acts.get(key) ?? null);

    return (
      <div className="factory-tools" data-tools="">
        <div aria-label="Floor" className="factory-tool-row" role="toolbar">
          <Tool
            glyph="labels"
            isOn={hasLabels}
            label={hasLabels ? "Hide labels" : "Show labels"}
            onPress={toggleLabels}
            shortcut={FACTORY_KEYS.labels}
          />
          {isStill ? null : (
            <Tool
              glyph={isPaused ? "play" : "pause"}
              label={isPaused ? "Resume" : "Pause"}
              onPress={toggleMotion}
              shortcut={FACTORY_KEYS.pause}
            />
          )}
          {canFill ? (
            <Tool
              fills
              glyph="screen"
              label="Full screen"
              onPress={onFill}
              shortcut={FACTORY_KEYS.screen}
            />
          ) : null}
          {onTour === null ? null : (
            <span className="contents" data-tour="">
              <Tool
                glyph="tour"
                isOn={isTouring}
                label={isTouring ? "End the tour" : "Take a tour"}
                onPress={onTour}
                shortcut={FACTORY_KEYS.tour}
              />
            </span>
          )}
        </div>
        <output className="text-muted text-xs">
          {isPaused && !isStill ? "Paused" : null}
        </output>
      </div>
    );
  }
);

FloorTools.displayName = "FloorTools";
