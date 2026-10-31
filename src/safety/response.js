// Foundation only: no evidence-backed recommendation engine has been validated.
// All patient-specific dose requests must therefore fail closed.
export function patientSpecificDoseGate() {
  return {
    allowed: false,
    reason: 'Patient-specific dosing is not available: clinical requirements, applicable source evidence and safety review have not been validated.',
    advice: 'Consult an appropriately qualified pharmacist and current applicable sources.',
  };
}
