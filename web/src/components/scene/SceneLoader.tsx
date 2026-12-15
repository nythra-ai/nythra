"use client";

import { Component, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";

// three.js needs the browser, so the scene is left out of the server render.
const Scene = dynamic(() => import("./Scene"), { ssr: false });

/** Turns the 3D scene off: the home page shows SceneNotice (see the data-scene rules in the CSS). */
function sceneOff() {
  document.documentElement.dataset.scene = "off";
}

/** If the 3D scene throws (a lost or refused WebGL context), fall back instead of leaving a blank page. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    sceneOff();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const noSubscribe = () => () => {};

/** The scene only mounts when the check in the document head found working WebGL. */
export function SceneLoader() {
  const enabled = useSyncExternalStore(
    noSubscribe,
    () => document.documentElement.dataset.scene === "on",
    () => false,
  );
  if (!enabled) return null;
  return (
    <SceneBoundary>
      <Scene />
    </SceneBoundary>
  );
}
