/**
 * 글을 쓰거나 커서를 옮겨 본문이 넘어갈 때 한 번에 튀지 않고 미끄러지듯 따라간다. 위로도 아래로도 같다.
 *
 * 본문을 넘기는 일은 그대로 ProseMirror와 브라우저가 한다. 그 결과로 정해진 자리(목표)만 읽고, 넘어가기 전의 자리로
 * 되돌린 다음 목표까지 화면마다 조금씩 넘긴다. 화면에 그리기 전에 되돌리므로 튄 모습은 보이지 않는다.
 * 움직이는 동안에도 스크롤 위치가 진짜 값이라, 이어서 친 글자의 자리를 편집기가 그대로 계산한다.
 *
 * - 글을 지워 본문이 짧아지면 브라우저가 스크롤 위치를 줄인다. 그때는 본문 끝에 빈 자리를 잠깐 두고 같은 방법으로 넘긴다.
 * - 마우스 휠, 스크롤 막대, 끌어서 고르기는 사용자가 넘기는 것이므로 따라가지 않고, 하던 움직임도 멈춘다.
 * - 아주 멀리 넘어가면(문서의 끝으로 가기) 끝의 일부만 미끄러진다.
 * - 메모를 열 때 커서를 끝에 두며 넘어가는 것은 따라가지 않는다. 키나 마우스를 한 번 쓴 뒤부터 따라간다.
 *
 * 스크롤 위치만 바꾸므로 저장과 IPC는 일어나지 않는다. 움직이지 않을 때는 화면마다 하는 일이 없다.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

import { prefersReducedMotion } from "../motion/prefersReducedMotion";

/** 목표까지 남은 거리가 이 시간마다 약 37%로 준다. 작을수록 빨리 따라간다. */
const FOLLOW_MILLISECONDS = 70;
/** 한 번에 계산하는 시간의 한도다. 화면이 잠깐 멈춘 뒤에 한꺼번에 넘어가지 않는다. */
const FRAME_LIMIT_MILLISECONDS = 50;
/** 미끄러지는 거리의 한도다. 보이는 높이에 곱한다. 더 멀면 이 거리만큼만 미끄러진다. */
const GLIDE_VIEWS = 0.6;
/** 키를 누른 뒤 브라우저가 본문을 넘겼는지 지켜보는 시간이다. */
const ARMED_MILLISECONDS = 120;

/** 미끄러지기 시작할 자리다. 목표에서 너무 멀면 한도만큼 떨어진 자리로 당긴다. */
export function glideStart(from: number, to: number, viewHeight: number): number {
  const limit = Math.max(1, viewHeight * GLIDE_VIEWS);
  return Math.abs(to - from) > limit ? to - Math.sign(to - from) * limit : from;
}

/** `seconds`가 지난 뒤의 자리다. 남은 거리가 일정한 비율로 줄어 끝으로 갈수록 느려진다. */
export function followStep(position: number, target: number, seconds: number): number {
  return target + (position - target) * Math.exp((-seconds * 1000) / FOLLOW_MILLISECONDS);
}

const followScrollKey = new PluginKey("followScroll");

export const FollowScroll = Extension.create({
  name: "followScroll",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: followScrollKey,
        view(view) {
          const scroller = view.dom.parentElement;
          if (!scroller || typeof requestAnimationFrame !== "function") return {};

          /** 사용자가 보고 있던 자리다. 따라가지 않은 스크롤이 끝날 때마다 고친다. */
          let rest = scroller.scrollTop;
          /** 움직이는 중의 자리와 목표다. */
          let motion: { position: number; target: number; time: number; frame: number } | null = null;
          /** 내가 마지막으로 넣은 스크롤 위치다. 이 값으로 온 스크롤 이벤트는 내 것이다. */
          let written: number | null = null;
          /** 본문이 짧아졌을 때 이전 자리까지 넘길 수 있게 두는 빈 자리다. */
          let spacer: HTMLElement | null = null;
          let armedUntil = 0;
          let pointerDown = false;
          let checking = false;
          /** 사용자가 이 편집기에서 키나 마우스를 쓴 적이 있는지다. 그 전의 넘김은 여는 과정이다. */
          let touched = false;

          const write = (top: number): void => {
            scroller.scrollTop = top;
            written = scroller.scrollTop;
          };

          const dropSpacer = (): void => {
            spacer?.remove();
            spacer = null;
          };

          const stop = (): void => {
            if (motion) cancelAnimationFrame(motion.frame);
            motion = null;
            dropSpacer();
            rest = scroller.scrollTop;
          };

          const step = (now: number): void => {
            if (!motion) return;
            const seconds = Math.max(0, Math.min(now - motion.time, FRAME_LIMIT_MILLISECONDS)) / 1000;
            motion.time = now;
            // 빈 자리를 둔 동안에는 본문이 더 짧아져도 브라우저가 위치를 줄이지 않는다. 빈 자리를 뺀 끝을 넘지 않게 목표를 고친다.
            if (spacer) {
              const end = scroller.scrollHeight - spacer.offsetHeight - scroller.clientHeight;
              motion.target = Math.min(motion.target, Math.max(0, end));
            }
            motion.position = followStep(motion.position, motion.target, seconds);
            if (Math.abs(motion.target - motion.position) < 0.5) {
              const { target } = motion;
              motion = null;
              dropSpacer();
              write(target);
              rest = scroller.scrollTop;
              return;
            }
            write(motion.position);
            motion.frame = requestAnimationFrame(step);
          };

          /** 본문이 방금 `target`으로 넘어갔다. 넘어가기 전의 자리로 되돌리고 거기서부터 따라간다. */
          const follow = (target: number): void => {
            const from = glideStart(motion ? motion.position : rest, target, scroller.clientHeight);
            if (Math.abs(target - from) < 1) {
              if (!motion) rest = target;
              return;
            }
            // 본문이 짧아져 이전 자리까지 넘길 수 없으면 모자란 만큼 끝에 빈 자리를 둔다.
            const short = from + scroller.clientHeight - scroller.scrollHeight;
            if (short > 0) {
              if (!spacer) {
                spacer = document.createElement("div");
                spacer.setAttribute("aria-hidden", "true");
                spacer.style.pointerEvents = "none";
                scroller.append(spacer);
              }
              spacer.style.height = `${Math.ceil(short + (spacer.offsetHeight || 0))}px`;
            }
            write(from);
            if (motion) {
              motion.position = from;
              motion.target = target;
            } else {
              motion = { position: from, target, time: performance.now(), frame: requestAnimationFrame(step) };
            }
          };

          /** 본문이 스스로 넘어갔는지 본다. 편집기가 화면을 고친 직후, 그리기 전에 부른다. */
          const check = (): void => {
            checking = false;
            if (view.isDestroyed) return;
            const now = scroller.scrollTop;
            if (written !== null && Math.abs(now - written) < 0.5) return;
            if (!motion && Math.abs(now - rest) < 0.5) return;
            follow(now);
          };

          const usable = (): boolean => touched && !pointerDown && view.hasFocus() && !prefersReducedMotion();

          const onScroll = (): void => {
            const now = scroller.scrollTop;
            // 내가 넣은 값이다.
            if (written !== null && Math.abs(now - written) < 0.5) return;
            written = null;
            // 키를 누른 직후에 브라우저가 넘긴 것이면 따라간다. 화살표 키로 화면 끝을 넘어갈 때다.
            if (performance.now() < armedUntil && usable()) {
              check();
              return;
            }
            // 사용자가 넘겼다. 하던 움직임을 멈춘다.
            if (motion) stop();
            else rest = now;
          };

          const onKeyDown = (): void => {
            touched = true;
            armedUntil = performance.now() + ARMED_MILLISECONDS;
          };
          const disarm = (): void => {
            armedUntil = 0;
            if (motion) stop();
          };
          const onPointerDown = (): void => {
            touched = true;
            pointerDown = true;
            disarm();
          };
          const onPointerUp = (): void => {
            pointerDown = false;
          };

          scroller.addEventListener("scroll", onScroll, { passive: true });
          scroller.addEventListener("wheel", disarm, { passive: true });
          scroller.addEventListener("pointerdown", onPointerDown, true);
          view.dom.addEventListener("keydown", onKeyDown, true);
          window.addEventListener("pointerup", onPointerUp, true);
          window.addEventListener("pointercancel", onPointerUp, true);
          window.addEventListener("blur", onPointerUp);

          return {
            update(updated, prev) {
              if (checking) return;
              if (!usable()) {
                // 따라가지 않는 동안에도 보고 있던 자리는 맞춰 둔다. 여는 동안 넘어간 자리가 다음 움직임의 시작이 된다.
                if (!touched) queueMicrotask(() => (rest = scroller.scrollTop));
                return;
              }
              if (updated.state.doc.eq(prev.doc) && updated.state.selection.eq(prev.selection)) return;
              // 편집기는 이 뒤에 커서가 보이도록 본문을 넘긴다. 그 일이 끝난 뒤, 화면에 그리기 전에 본다.
              checking = true;
              queueMicrotask(check);
            },
            destroy() {
              if (motion) cancelAnimationFrame(motion.frame);
              motion = null;
              dropSpacer();
              scroller.removeEventListener("scroll", onScroll);
              scroller.removeEventListener("wheel", disarm);
              scroller.removeEventListener("pointerdown", onPointerDown, true);
              view.dom.removeEventListener("keydown", onKeyDown, true);
              window.removeEventListener("pointerup", onPointerUp, true);
              window.removeEventListener("pointercancel", onPointerUp, true);
              window.removeEventListener("blur", onPointerUp);
            },
          };
        },
      }),
    ];
  },
});
