/** The cell an arrow key moves focus to, staying on the board without wrapping; `undefined` for other keys. */
export function neighborCell(
  key: string,
  index: number,
  width: number,
  height: number
): number | undefined {
  switch (key) {
    case "ArrowLeft":
      return index % width > 0 ? index - 1 : index;
    case "ArrowRight":
      return index % width < width - 1 ? index + 1 : index;
    case "ArrowUp":
      return index >= width ? index - width : index;
    case "ArrowDown":
      return index < width * (height - 1) ? index + width : index;
    default:
      return undefined;
  }
}
