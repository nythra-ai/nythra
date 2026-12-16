"use client";

import { Component, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useFrameRateGuard } from "../scene/useFrameRateGuard";

const FeatureScene = dynamic(() => import("./FeatureScene"), { ssr: false });

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    document.documentElement.dataset.scene = "off";
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const noSubscribe = () => () => {};

/** The 3D card, until it proves too slow for this machine (then the static card shows). */
function GuardedCard({ index }: { index: number }) {
  const tooSlow = useFrameRateGuard();
  if (tooSlow) return null;
  return (
    <Boundary>
      <FeatureScene index={index} />
    </Boundary>
  );
}

/** The 3D card, only where the head check found WebGL on a graphics card; the page's static card shows otherwise. */
export function FeatureVisual({ index }: { index: number }) {
  const enabled = useSyncExternalStore(noSubscribe, () => document.documentElement.dataset.scene === "on", () => false);
  if (!enabled) return null;
  return <GuardedCard index={index} />;
}
