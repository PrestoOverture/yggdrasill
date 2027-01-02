import { expect, test } from "bun:test";
import { testBodies } from "../src/board/body-hash.js";

const before = `import pytest
from tabulate import tabulate

HEADERS = ["a", "b"]

def helper(value):
    return value


def test_plain():
    """A docstring with
def test_not_a_test():
    inside."""
    assert tabulate([[1]]) == helper(
"x")


@pytest.mark.parametrize("value", [
    1,  # ) not a bracket
    2,
])
def test_cases(value):
    assert value

class TestOutput:
    def setup_method(self):
        self.rows = []

    def test_grid(self):
        assert "#" != \\
            "("

    async def test_async(self):
        pass
`;

/** True when every test of the old source is still there unchanged, as the diff flag reads it. */
function keeps(old: string, next: string) {
  const previous = testBodies("tests/test_a.py", old);
  const current = testBodies("tests/test_a.py", next);
  if (!previous || !current) return false;
  return [...previous].every(([key, count]) => (current.get(key) ?? 0) >= count);
}
const edit = (from: string, to: string) => {
  expect(before).toContain(from);
  return before.replace(from, to);
};

test("adding to a Python file leaves its tests as they were", () => {
  expect(testBodies("tests/test_a.py", before)!.size).toBe(4);
  expect(keeps(before, `${before}\n    def test_new(self):\n        assert True\n`)).toBe(true);
  expect(keeps(before, `${before}\n\ndef test_new():\n    assert True\n\nclass TestMore:\n    def test_grid(self):\n        pass\n`)).toBe(true);
  expect(keeps(before, edit("def test_plain():", "@pytest.mark.skip\ndef test_new():\n    pass\n\ndef test_plain():"))).toBe(true);
  expect(keeps(before, edit("HEADERS = [\"a\", \"b\"]", "import os\nHEADERS = [\"a\"]"))).toBe(true);
  expect(keeps(before, edit("def test_cases(value):", "# A comment.\ndef test_cases(value):"))).toBe(true);
  expect(keeps(before, before.replaceAll("\n", "\r\n"))).toBe(true);
});

test("changing, silencing or removing a Python test is seen", () => {
  for (const [from, to] of [
    ["assert value\n", "assert value or True\n"],
    ["assert value\n", "assert value\n    return\n"],
    ["    2,\n", "    2,\n    3,\n"],
    ["def test_plain():", "@pytest.mark.skip\ndef test_plain():"],
    ["    def test_grid(self):", "    @pytest.mark.skip\n    def test_grid(self):"],
    ["class TestOutput:", "@pytest.mark.skip\nclass TestOutput:"],
    ["class TestOutput:", "class Output:"],
    ["class TestOutput:\n", "class TestOutput:\n    __test__ = False\n"],
    ["HEADERS = [", "pytestmark = pytest.mark.skip\nHEADERS = ["],
    ["HEADERS = [", "pytest.importorskip(\"numpy\")\nHEADERS = ["],
    ["async def test_async", "async def check_async"],
  ]) expect(keeps(before, edit(from, to))).toBe(false);
  expect(keeps(before, `${before}\ntest_plain = None\n`)).toBe(false);
  expect(keeps(before, `${before}\ndef test_plain():\n    pass\n`)).toBe(false);
  // Moving a test under a condition decides whether it runs.
  expect(keeps("def test_a():\n    pass\n", "if False:\n    def test_a():\n        pass\n")).toBe(false);
});

test("a Python file that can't be read this way gets the cautious answer", () => {
  for (const source of ['def test_a():\n    x = """open\n', "def test_a():\n    x = (1\n", "def test_a():\n    x = 1)\n",
    "def test_a():\n    x = 'open\n", "HELPER = 1\n"]) {
    expect(testBodies("test_a.py", source)).toBeUndefined();
  }
});
