import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scanTestQuality } from "../src/testQualityScanner.js";

const RUBY_WITH_PRISM = spawnSync("ruby", ["-rprism", "-e", "exit 0"]).status === 0;

describe.skipIf(!RUBY_WITH_PRISM)("scanTestQuality (requires ruby with prism)", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "rfe-test-quality-"));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("counts RSpec examples, assertions, mocks, hooks, and state writes", async () => {
    await mkdir(path.join(tempDir, "spec"), { recursive: true });
    await writeFile(
      path.join(tempDir, "spec/order_spec.rb"),
      [
        "RSpec.describe Order do",
        "  before(:all) { @@counter = 0 }",
        "  before { @order = build(:order) }",
        "  after { cleanup }",
        "  it 'creates' do",
        "    expect(Order.new).to be_valid",
        "    expect(1).to eq(1)",
        "  end",
        "  it 'mocks' do",
        "    allow(Order).to receive(:new).and_return(double(:order))",
        "    expect(true).to be(true)",
        "  end",
        "end",
      ].join("\n"),
    );

    const scan = await scanTestQuality(tempDir);
    expect(scan.status).toBe("ok");
    const file = scan.files["spec/order_spec.rb"];
    expect(file).toBeDefined();
    expect(file!.testMethods).toBe(2);
    expect(file!.assertions).toBe(3);
    expect(file!.mocks).toBe(2);
    expect(file!.hasSetup).toBe(true);
    expect(file!.hasTeardown).toBe(true);
    expect(file!.orderDependenceHooks).toBe(1);
    expect(file!.sharedStateWrites).toBe(1);
  });

  it("ignores non-test Ruby files and counts Minitest style tests", async () => {
    await mkdir(path.join(tempDir, "app/models"), { recursive: true });
    await mkdir(path.join(tempDir, "test/models"), { recursive: true });
    await writeFile(path.join(tempDir, "app/models/order.rb"), "class Order\n  def total; 1; end\nend\n");
    await writeFile(
      path.join(tempDir, "test/models/order_test.rb"),
      [
        "class OrderTest < Minitest::Test",
        "  def setup",
        "    @order = Order.new",
        "  end",
        "  def test_total",
        "    assert_equal 1, @order.total",
        "  end",
        "end",
      ].join("\n"),
    );

    const scan = await scanTestQuality(tempDir);
    expect(scan.status).toBe("ok");
    expect(Object.keys(scan.files)).toEqual(["test/models/order_test.rb"]);
    expect(scan.files["test/models/order_test.rb"]).toMatchObject({
      testMethods: 1,
      assertions: 1,
      mocks: 0,
      hasSetup: true,
      hasTeardown: false,
    });
  });
});
