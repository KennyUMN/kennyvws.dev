export interface EcgDemoButton {
  id: string;
  code: string;
  label: string;
  ecgId: number;
}

export const ecgDemo = {
  published: true,
  manifest: "/models/ecg/model.json",
  sizeNote: "650 KB",
  samples: [
    { id: "clbbb", code: "CLBBB", label: "Complete LBBB", ecgId: 180 },
    { id: "afib", code: "AFIB", label: "Atrial fibrillation", ecgId: 16834 },
    { id: "1avb", code: "1AVB", label: "First-degree AV block", ecgId: 685 },
    { id: "norm", code: "NORM", label: "Normal sinus", ecgId: 57 },
  ] satisfies EcgDemoButton[],
};
