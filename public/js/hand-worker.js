let detector;
let ctx;

async function load({ library, model }) {
  const { FilesetResolver, HandLandmarker } = await import(`${library}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${library}/wasm`, true);
  detector = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: model, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.6,
  });
}

function detect({ bitmap, time }) {
  const { width, height } = bitmap;
  if (!ctx || ctx.canvas.width !== width || ctx.canvas.height !== height) {
    ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return detector.detectForVideo(ctx.getImageData(0, 0, width, height), time).landmarks[0] || null;
}

onmessage = async ({ data }) => {
  const { id } = data;
  try {
    if (data.library) { await load(data); postMessage({ id }); }
    else postMessage({ id, hand: detect(data) });
  } catch (error) { postMessage({ id, error: String(error) }); }
};
