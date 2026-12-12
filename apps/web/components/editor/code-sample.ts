/**
 * The sample a fresh, unlinked code panel opens with: a small commented graph
 * a person can read, edit and generate as it stands. It is shown only while
 * the panel has never been typed in and holds no unbound draft, so generating
 * it or editing it replaces it for good.
 */
export const SAMPLE_SOURCE =
  '// A diagram as code. Edit, then Generate.\n// flow\ntitle Pipeline\ndirection right\n\ngroup Staging {\n  Upload [ellipse, blue]\n  Validate [rectangle, green]\n}\nPublish [diamond, orange]\n\nUpload -> Validate: checks\nValidate -> Publish: ready';
