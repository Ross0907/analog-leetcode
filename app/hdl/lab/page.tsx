import type { Metadata } from 'next';
import Link from 'next/link';
import { CircuitBoard } from 'lucide-react';
import { HDL_CHALLENGES, type HdlChallenge } from '@/lib/hdl-challenges';
import { HdlWorkspace } from '../../components/hdl-workspace';
import { SiteHeader } from '../../components/site-header';
import styles from '../[slug]/workspace-page.module.css';

export const metadata: Metadata = {
  title: 'HDL Lab',
  description: 'Build and simulate your own Verilog or SystemVerilog designs, explore RTL schematics, and inspect digital waveforms.',
};

const examples = [
  { id: 'counter', label: 'Counter', challenge: 'enabled-counter' },
  { id: 'mux', label: 'Multiplexer', challenge: 'word-multiplexer' },
  { id: 'pwm', label: 'PWM', challenge: 'pwm-dac' },
  { id: 'blank', label: 'Blank design', challenge: null },
] as const;

const blankDesign = `module top_module(input wire clk, output wire out);
  assign out = clk;
endmodule
`;
const blankTestbench = `\`timescale 1ns/1ps
module tb;
  reg clk = 0;
  wire out;
  top_module dut(.clk(clk), .out(out));
  always #5 clk = ~clk;
  initial begin
    $dumpfile("dump.vcd");
    $dumpvars(0, tb);
    #40 $finish;
  end
endmodule
`;

export default async function HdlLabPage({ searchParams }: { searchParams: Promise<{ example?: string | string[] }> }) {
  const { example } = await searchParams;
  const current = examples.find(item => item.id === example) ?? examples[0];
  const source = HDL_CHALLENGES.find(challenge => challenge.slug === current.challenge);
  const draftKey = current.id === 'counter' ? 'playground' : `lab-${current.id}`;
  const design: Omit<HdlChallenge, 'solution'> = {
    slug: draftKey,
    title: current.label,
    level: source?.level ?? 'Easy',
    topic: source?.topic ?? 'Digital design',
    description: 'Edit design.sv and tb.sv, run the simulation, or open Schematic to elaborate the design. Each example keeps its own draft in this browser.',
    specification: [],
    starter: source?.solution ?? blankDesign,
    testbench: source?.testbench ?? blankTestbench,
    checks: source?.checks ?? 0,
  };

  return <div className={styles.shell}>
    <SiteHeader active="hdl-lab" compact />
    <main className={styles.workbench}>
      <div className={styles.labBar}>
        <div className={styles.labTitle}><CircuitBoard size={16} /><h1>HDL Lab</h1></div>
        <nav aria-label="HDL lab examples">
          {examples.map(item => <Link key={item.id} href={item.id === 'counter' ? '/hdl/lab' : `/hdl/lab?example=${item.id}`}
            aria-current={item.id === current.id ? 'page' : undefined}>{item.label}</Link>)}
        </nav>
      </div>
      <HdlWorkspace key={draftKey} challenge={design} playground />
    </main>
  </div>;
}
