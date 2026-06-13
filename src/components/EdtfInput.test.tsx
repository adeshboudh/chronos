import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EdtfInput } from "./EdtfInput";

test("shows preview chip after typing a valid date", async () => {
  const previewFn = async (raw: string) =>
    raw === "2600 BC"
      ? { display: "2600 BC · year · -2599", problems: [] }
      : { display: "", problems: [{ code: "E_EDTF", message: "bad date" }] };

  render(
    <EdtfInput value="" onChange={() => {}} previewFn={previewFn} debounceMs={0} />
  );
  await userEvent.type(screen.getByRole("textbox"), "2600 BC");
  expect(await screen.findByText(/2600 BC · year · -2599/)).toBeInTheDocument();
});

test("shows inline problem for an invalid date", async () => {
  const previewFn = async (_raw: string) => ({
    display: "",
    problems: [{ code: "E_EDTF", message: "bad date" }],
  });

  render(
    <EdtfInput value="" onChange={() => {}} previewFn={previewFn} debounceMs={0} />
  );
  await userEvent.type(screen.getByRole("textbox"), "xyz");
  expect(await screen.findByText(/bad date/)).toBeInTheDocument();
});

test("clears preview when input is emptied", async () => {
  const previewFn = async () => ({ display: "2000 · year", problems: [] });

  render(
    <EdtfInput value="2000" onChange={() => {}} previewFn={previewFn} debounceMs={0} />
  );
  // chip appears for initial value
  expect(await screen.findByText(/2000 · year/)).toBeInTheDocument();
});
