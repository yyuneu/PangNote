import { invoke } from "@tauri-apps/api/core";

/** 저장된 이미지의 정보다. */
export interface ImageMeta {
  id: string;
  mime: string;
  /** 화면에 보이는 방향의 가로와 세로다. */
  width: number;
  height: number;
  /** 저장된 내용의 바이트 수다. */
  bytes: number;
}

/** 파일이 넣을 수 있는 이미지일 때의 식별자와 넣었을 때의 크기다. */
export interface ImageProbe {
  id: string;
  width: number;
  height: number;
}

/** 이미지가 차지하는 용량이다. */
export interface ImageUsage {
  count: number;
  bytes: number;
}

/** 화면이 저장된 이미지를 읽는 주소다. 식별자가 내용의 해시이므로 같은 주소의 내용은 바뀌지 않는다. */
export function imageUrl(id: string): string {
  return `http://pnimg.localhost/${id}`;
}

/** 이미지의 원본 내용을 저장한다. 큰 이미지는 줄여서 저장한다. 같은 내용이 이미 있으면 그 정보를 준다. */
export function storeImage(bytes: Uint8Array): Promise<ImageMeta> {
  return invoke<ImageMeta>("store_image", bytes);
}

/** 파일이 이미지인지 확인한다. 이미지가 아니면 `null`이다. 너무 크면 이유와 함께 실패한다. */
export function probeImageFile(path: string): Promise<ImageProbe | null> {
  return invoke<ImageProbe | null>("probe_image_file", { path });
}

/** 파일의 이미지를 저장한다. 원본 파일은 건드리지 않는다. */
export function importImageFile(path: string): Promise<ImageMeta> {
  return invoke<ImageMeta>("import_image_file", { path });
}

/** 저장된 이미지의 내용이다. */
export function readImage(id: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_image", { id });
}

export function getImageUsage(): Promise<ImageUsage> {
  return invoke<ImageUsage>("image_usage");
}

/** Windows 기본 선택 창으로 넣을 이미지 파일을 고른다. 고르지 않으면 `null`이다. */
export function pickImageFile(): Promise<string | null> {
  return invoke<string | null>("pick_image_file");
}

/** 저장된 이미지를 사용자가 고른 자리에 파일로 저장한다. 고르지 않고 닫으면 `false`다. */
export function saveImageAs(id: string): Promise<boolean> {
  return invoke<boolean>("save_image_as", { id });
}

/** 이미지를 따로 뜨는 창에서 크게 본다. 창이 이미 있으면 그 창의 그림을 바꾼다. */
export function openImageWindow(id: string): Promise<void> {
  return invoke<void>("open_image_window", { id });
}

/** 이미지 창이 지금 보여 줄 이미지의 식별자다. 창이 뜨는 사이에 다른 이미지를 열었으면 그 이미지다. */
export function getImageWindowTarget(): Promise<string> {
  return invoke<string>("image_window_target");
}

/** 저장된 이미지의 정보다. 저장소에 없으면 `null`이다. */
export function getImageMeta(id: string): Promise<ImageMeta | null> {
  return invoke<ImageMeta | null>("image_meta", { id });
}
