// This file is AUTO-GENERATED. Do not edit manually.
import * as alerts from "./alerts";
import * as arrays from "./arrays";
import * as barmerge from "./barmerge";
import * as barstate from "./barstate";
import * as cast from "./cast";
import * as chart from "./chart";
import * as color from "./color";
import * as core from "./core";
import * as dataset from "./dataset";
import * as display from "./display";
import * as drawings from "./drawings";
import * as errors from "./errors";
import * as font from "./font";
import * as footprint from "./footprint";
import * as format from "./format";
import * as input from "./input";
import * as inputs from "./inputs";
import * as late_members from "./late_members";
import * as logging from "./logging";
import * as maps from "./maps";
import * as math from "./math";
import * as matrix from "./matrix";
import * as mtf from "./mtf";
import * as request from "./request";
import * as scale from "./scale";
import * as session from "./session";
import * as sources from "./sources";
import * as str from "./str";
import * as strategy from "./strategy";
import * as syminfo from "./syminfo";
import * as ta from "./ta";
import * as time from "./time";
import * as trades from "./trades";
import * as ui from "./ui";
import * as v6_members from "./v6_members";

export interface PineType {
    kind: "scalar" | "series" | "tuple";
    type?: string;
    itemTypes?: PineType[];
}

export interface StdlibEntry {
    uses_context: boolean;
    args: string[];
    is_getter: boolean;
    returns: PineType;
    is_value: boolean;
    ref: any;
}

export function getGeneratedRegistry(): Record<string, StdlibEntry> {
    return {
      "alert.freq_once_per_bar": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: alerts.alert["freq_once_per_bar"]
      },
      "alert.freq_once_per_bar_close": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: alerts.alert["freq_once_per_bar_close"]
      },
      "alert.freq_all": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: alerts.alert["freq_all"]
      },
      "array.new_float": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_float"]
      },
      "array.new_int": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_int"]
      },
      "array.new_bool": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_bool"]
      },
      "array.new_string": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_string"]
      },
      "array.new_color": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_color"]
      },
      "array.new_line": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_line"]
      },
      "array.new_linefill": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_linefill"]
      },
      "array.percentile_nearest_rank": {
          uses_context: false,
          args: ["id","percentage"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["percentile_nearest_rank"]
      },
      "array.percentile_linear_interpolation": {
          uses_context: false,
          args: ["id","percentage"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["percentile_linear_interpolation"]
      },
      "array.new_label": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_label"]
      },
      "array.new_box": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_box"]
      },
      "array.new_table": {
          uses_context: false,
          args: ["size","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["new_table"]
      },
      "array.from": {
          uses_context: false,
          args: ["items"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["from"]
      },
      "array.get": {
          uses_context: true,
          args: ["id","index"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["get"]
      },
      "array.set": {
          uses_context: true,
          args: ["id","index","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["set"]
      },
      "array.size": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["size"]
      },
      "array.first": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["first"]
      },
      "array.last": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["last"]
      },
      "array.binary_search": {
          uses_context: true,
          args: ["id","value","sort_field"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["binary_search"]
      },
      "array.push": {
          uses_context: false,
          args: ["id","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["push"]
      },
      "array.pop": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["pop"]
      },
      "array.shift": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["shift"]
      },
      "array.unshift": {
          uses_context: false,
          args: ["id","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["unshift"]
      },
      "array.insert": {
          uses_context: true,
          args: ["id","index","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["insert"]
      },
      "array.remove": {
          uses_context: true,
          args: ["id","index"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["remove"]
      },
      "array.clear": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["clear"]
      },
      "array.fill": {
          uses_context: false,
          args: ["id","value","index_from","index_to"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["fill"]
      },
      "array.copy": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["copy"]
      },
      "array.slice": {
          uses_context: false,
          args: ["id","index_from","index_to"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["slice"]
      },
      "array.concat": {
          uses_context: false,
          args: ["id1","id2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["concat"]
      },
      "array.reverse": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["reverse"]
      },
      "array.sort_indices": {
          uses_context: true,
          args: ["id","order","sort_field"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["sort_indices"]
      },
      "array.sort": {
          uses_context: true,
          args: ["id","order","sort_field"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["sort"]
      },
      "array.binary_search_leftmost": {
          uses_context: true,
          args: ["id","value","sort_field"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["binary_search_leftmost"]
      },
      "array.binary_search_rightmost": {
          uses_context: true,
          args: ["id","value","sort_field"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["binary_search_rightmost"]
      },
      "array.some": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["some"]
      },
      "array.every": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["every"]
      },
      "array.abs": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["abs"]
      },
      "array.percentrank": {
          uses_context: false,
          args: ["id","index"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["percentrank"]
      },
      "array.includes": {
          uses_context: false,
          args: ["id","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["includes"]
      },
      "array.indexof": {
          uses_context: false,
          args: ["id","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["indexof"]
      },
      "array.lastindexof": {
          uses_context: false,
          args: ["id","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["lastindexof"]
      },
      "array.sum": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["sum"]
      },
      "array.avg": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["avg"]
      },
      "array.min": {
          uses_context: false,
          args: ["id","nth"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["min"]
      },
      "array.max": {
          uses_context: false,
          args: ["id","nth"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["max"]
      },
      "array.range": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["range"]
      },
      "array.median": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["median"]
      },
      "array.mode": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["mode"]
      },
      "array.variance": {
          uses_context: true,
          args: ["id","biased"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["variance"]
      },
      "array.stdev": {
          uses_context: true,
          args: ["id","biased"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["stdev"]
      },
      "array.standardize": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["standardize"]
      },
      "array.covariance": {
          uses_context: true,
          args: ["id1","id2","biased"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["covariance"]
      },
      "array.join": {
          uses_context: false,
          args: ["id","separator"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: arrays.array["join"]
      },
      "order.ascending": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: arrays.order["ascending"]
      },
      "order.descending": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: arrays.order["descending"]
      },
      "barmerge.lookahead_on": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: barmerge.lookahead_on
      },
      "barmerge.lookahead_off": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: barmerge.lookahead_off
      },
      "barmerge.gaps_off": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: barmerge.gaps_off
      },
      "barmerge.gaps_on": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: barmerge.gaps_on
      },
      "barstate.ishistory": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: barstate.ishistory
      },
      "barstate.isrealtime": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: barstate.isrealtime
      },
      "barstate.isnew": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: barstate.isnew
      },
      "barstate.islast": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: barstate.islast
      },
      "barstate.isfirst": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: barstate.isfirst
      },
      "barstate.isconfirmed": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: barstate.isconfirmed
      },
      "barstate.islastconfirmedhistory": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: barstate.islastconfirmedhistory
      },
      "cast.float": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"float} `x` as a float, or na."},
          is_value: false,
          ref: cast.float
      },
      "cast.bool": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"bool} `x` as a boolean, or na."},
          is_value: false,
          ref: cast.bool
      },
      "cast.string": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"string} `x` as a string, or na."},
          is_value: false,
          ref: cast.string
      },
      "cast.line": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"line} `x` as a line id, or na."},
          is_value: false,
          ref: cast.line
      },
      "cast.linefill": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"linefill} `x` as a linefill id, or na."},
          is_value: false,
          ref: cast.linefill
      },
      "cast.label": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"label} `x` as a label id, or na."},
          is_value: false,
          ref: cast.label
      },
      "cast.box": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"box} `x` as a box id, or na."},
          is_value: false,
          ref: cast.box
      },
      "cast.table": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"table} `x` as a table id, or na."},
          is_value: false,
          ref: cast.table
      },
      "period": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"The resolution string."},
          is_value: false,
          ref: chart.period
      },
      "interval": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"Minutes per bar, 0 for daily and above."},
          is_value: false,
          ref: chart.interval
      },
      "isintraday": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.isintraday
      },
      "isdaily": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.isdaily
      },
      "isdwm": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.isdwm
      },
      "isweekly": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.isweekly
      },
      "ismonthly": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.ismonthly
      },
      "ticker": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.ticker
      },
      "timenow": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"UNIX timestamp in milliseconds."},
          is_value: false,
          ref: chart.timenow
      },
      "updatetime": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"UNIX timestamp in milliseconds."},
          is_value: false,
          ref: chart.updatetime
      },
      "heikinashi": {
          uses_context: false,
          args: ["symbol"],
          is_getter: false,
          returns: {"kind":"scalar","type":"The symbol, marked for Heikin-Ashi transformation."},
          is_value: false,
          ref: chart.heikinashi
      },
      "heikenashi": {
          uses_context: false,
          args: ["symbol"],
          is_getter: false,
          returns: {"kind":"scalar","type":"The symbol, marked for Heikin-Ashi transformation."},
          is_value: false,
          ref: chart.heikenashi
      },
      "renko": {
          uses_context: false,
          args: ["symbol","style","param","request_wicks","source"],
          is_getter: false,
          returns: {"kind":"scalar","type":"The symbol, marked for Renko bricks."},
          is_value: false,
          ref: chart.renko
      },
      "linebreak": {
          uses_context: false,
          args: ["symbol","lines","number_of_lines"],
          is_getter: false,
          returns: {"kind":"scalar","type":"The symbol, marked for Line Break lines."},
          is_value: false,
          ref: chart.linebreak
      },
      "kagi": {
          uses_context: false,
          args: ["symbol","reversal"],
          is_getter: false,
          returns: {"kind":"scalar","type":"Never returns — Kagi lines cannot be rebuilt here."},
          is_value: false,
          ref: chart.kagi
      },
      "pointfigure": {
          uses_context: false,
          args: ["symbol","source","style","param","reversal"],
          is_getter: false,
          returns: {"kind":"scalar","type":"Never returns — P&F columns cannot be rebuilt here."},
          is_value: false,
          ref: chart.pointfigure
      },
      "timeframe.in_seconds": {
          uses_context: true,
          args: ["timeframe"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.timeframe["in_seconds"]
      },
      "timeframe.from_seconds": {
          uses_context: false,
          args: ["seconds"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.timeframe["from_seconds"]
      },
      "timeframe.change": {
          uses_context: true,
          args: ["timeframe"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.timeframe["change"]
      },
      "timeframe.isseconds": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.timeframe["isseconds"]
      },
      "timeframe.isminutes": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.timeframe["isminutes"]
      },
      "timeframe.isdwm": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.timeframe["isdwm"]
      },
      "timeframe.isticks": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.timeframe["isticks"]
      },
      "chart.point.new": {
          uses_context: false,
          args: ["time","index","price"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["point"]["new"]
      },
      "chart.point.now": {
          uses_context: true,
          args: ["price"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["point"]["now"]
      },
      "chart.point.from_index": {
          uses_context: false,
          args: ["index","price"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["point"]["from_index"]
      },
      "chart.point.from_time": {
          uses_context: false,
          args: ["time","price"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["point"]["from_time"]
      },
      "chart.point.copy": {
          uses_context: false,
          args: ["p"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["point"]["copy"]
      },
      "chart.bg_color": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["bg_color"]
      },
      "chart.fg_color": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["fg_color"]
      },
      "chart.is_standard": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["is_standard"]
      },
      "chart.is_heikinashi": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["is_heikinashi"]
      },
      "chart.is_kagi": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["is_kagi"]
      },
      "chart.is_linebreak": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["is_linebreak"]
      },
      "chart.is_pnf": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["is_pnf"]
      },
      "chart.is_range": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["is_range"]
      },
      "chart.is_renko": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["is_renko"]
      },
      "chart.left_visible_bar_time": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["left_visible_bar_time"]
      },
      "chart.right_visible_bar_time": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: chart.chart["right_visible_bar_time"]
      },
      "sunday": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: chart.sunday
      },
      "monday": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: chart.monday
      },
      "tuesday": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: chart.tuesday
      },
      "wednesday": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: chart.wednesday
      },
      "thursday": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: chart.thursday
      },
      "friday": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: chart.friday
      },
      "saturday": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: chart.saturday
      },
      "HEIKINASHI_PREFIX": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: chart.HEIKINASHI_PREFIX
      },
      "color.new": {
          uses_context: false,
          args: ["color","transp"],
          is_getter: false,
          returns: {"kind":"scalar","type":"color"},
          is_value: false,
          ref: (color.default || color)["new"]
      },
      "color.rgb": {
          uses_context: false,
          args: ["red","green","blue","transp"],
          is_getter: false,
          returns: {"kind":"scalar","type":"color"},
          is_value: false,
          ref: (color.default || color)["rgb"]
      },
      "color.from_gradient": {
          uses_context: false,
          args: ["value","bottom_value","top_value","bottom_color","top_color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"color"},
          is_value: false,
          ref: (color.default || color)["from_gradient"]
      },
      "color.r": {
          uses_context: false,
          args: ["color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"color"},
          is_value: false,
          ref: (color.default || color)["r"]
      },
      "color.g": {
          uses_context: false,
          args: ["color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"color"},
          is_value: false,
          ref: (color.default || color)["g"]
      },
      "color.b": {
          uses_context: false,
          args: ["color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"color"},
          is_value: false,
          ref: (color.default || color)["b"]
      },
      "color.t": {
          uses_context: false,
          args: ["color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"color"},
          is_value: false,
          ref: (color.default || color)["t"]
      },
      "na": {
          uses_context: true,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.na
      },
      "nz": {
          uses_context: false,
          args: ["x","y"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.nz
      },
      "$pick": {
          uses_context: false,
          args: ["cond","t","f"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.$pick
      },
      "iff": {
          uses_context: false,
          args: ["cond","t","f"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.iff
      },
      "safe_add": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_add
      },
      "safe_sub": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_sub
      },
      "safe_eq": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_eq
      },
      "safe_ne": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_ne
      },
      "safe_lt": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_lt
      },
      "safe_gt": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_gt
      },
      "safe_le": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_le
      },
      "safe_ge": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_ge
      },
      "safe_eq_na": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_eq_na
      },
      "safe_ne_na": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_ne_na
      },
      "safe_lt_na": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_lt_na
      },
      "safe_gt_na": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_gt_na
      },
      "safe_le_na": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_le_na
      },
      "safe_ge_na": {
          uses_context: false,
          args: ["a","b"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.safe_ge_na
      },
      "tostring": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.tostring
      },
      "abs": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.abs
      },
      "acos": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.acos
      },
      "asin": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.asin
      },
      "atan": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.atan
      },
      "ceil": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.ceil
      },
      "cos": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.cos
      },
      "exp": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.exp
      },
      "floor": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.floor
      },
      "log": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.log
      },
      "log10": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.log10
      },
      "max": {
          uses_context: false,
          args: ["args"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.max
      },
      "min": {
          uses_context: false,
          args: ["args"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.min
      },
      "pow": {
          uses_context: false,
          args: ["x","y"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.pow
      },
      "round": {
          uses_context: false,
          args: ["x","precision"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.round
      },
      "sign": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.sign
      },
      "sin": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.sin
      },
      "sqrt": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.sqrt
      },
      "tan": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.tan
      },
      "avg": {
          uses_context: false,
          args: ["args"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.avg
      },
      "int": {
          uses_context: false,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"int} `x` truncated toward zero, or na."},
          is_value: false,
          ref: core.int
      },
      "max_bars_back": {
          uses_context: false,
          args: ["series","num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: core.max_bars_back
      },
      "FLOAT_TOLERANCE": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.FLOAT_TOLERANCE
      },
      "red": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.red
      },
      "green": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.green
      },
      "blue": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.blue
      },
      "orange": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.orange
      },
      "teal": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.teal
      },
      "navy": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.navy
      },
      "white": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.white
      },
      "black": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.black
      },
      "gray": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.gray
      },
      "purple": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.purple
      },
      "yellow": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.yellow
      },
      "lime": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.lime
      },
      "aqua": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.aqua
      },
      "fuchsia": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.fuchsia
      },
      "olive": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.olive
      },
      "maroon": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.maroon
      },
      "silver": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: core.silver
      },
      "last_bar_index": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"The last bar's index, known from the first bar."},
          is_value: false,
          ref: dataset.last_bar_index
      },
      "last_bar_time": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"The last bar's opening time, known from the first bar."},
          is_value: false,
          ref: dataset.last_bar_time
      },
      "display.none": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: display.display["none"]
      },
      "display.data_window": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: display.display["data_window"]
      },
      "display.pane": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: display.display["pane"]
      },
      "display.price_scale": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: display.display["price_scale"]
      },
      "display.status_line": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: display.display["status_line"]
      },
      "display.pine_screener": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: display.display["pine_screener"]
      },
      "display.all": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: display.display["all"]
      },
      "line.new": {
          uses_context: true,
          args: ["x1","y1","x2","y2","xloc","extend","color","style","width"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["new"]
      },
      "line.set_x1": {
          uses_context: true,
          args: ["id","x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_x1"]
      },
      "line.set_y1": {
          uses_context: true,
          args: ["id","y"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_y1"]
      },
      "line.set_x2": {
          uses_context: true,
          args: ["id","x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_x2"]
      },
      "line.set_y2": {
          uses_context: true,
          args: ["id","y"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_y2"]
      },
      "line.set_width": {
          uses_context: true,
          args: ["id","width"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_width"]
      },
      "line.set_xloc": {
          uses_context: true,
          args: ["id","x1","x2","xloc"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_xloc"]
      },
      "line.set_extend": {
          uses_context: true,
          args: ["id","extend"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_extend"]
      },
      "line.set_color": {
          uses_context: true,
          args: ["id","color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_color"]
      },
      "line.set_style": {
          uses_context: true,
          args: ["id","style"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_style"]
      },
      "line.get_x1": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["get_x1"]
      },
      "line.get_y1": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["get_y1"]
      },
      "line.get_x2": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["get_x2"]
      },
      "line.get_y2": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["get_y2"]
      },
      "line.set_xy1": {
          uses_context: true,
          args: ["id","x","y"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_xy1"]
      },
      "line.set_xy2": {
          uses_context: true,
          args: ["id","x","y"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_xy2"]
      },
      "line.set_first_point": {
          uses_context: true,
          args: ["id","point"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_first_point"]
      },
      "line.set_second_point": {
          uses_context: true,
          args: ["id","point"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["set_second_point"]
      },
      "line.get_price": {
          uses_context: true,
          args: ["id","x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["get_price"]
      },
      "line.delete": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["delete"]
      },
      "line.all": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["all"]
      },
      "line.copy": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.line["copy"]
      },
      "line.style_solid": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.line["style_solid"]
      },
      "line.style_dotted": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.line["style_dotted"]
      },
      "line.style_dashed": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.line["style_dashed"]
      },
      "line.style_arrow_left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.line["style_arrow_left"]
      },
      "line.style_arrow_right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.line["style_arrow_right"]
      },
      "line.style_arrow_both": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.line["style_arrow_both"]
      },
      "label.new": {
          uses_context: true,
          args: ["x","y","text","xloc","yloc","color","style","textcolor","size","textalign","tooltip","text_font_family","force_overlay","text_formatting"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["new"]
      },
      "label.set_x": {
          uses_context: true,
          args: ["id","x"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_x"]
      },
      "label.set_y": {
          uses_context: true,
          args: ["id","y"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_y"]
      },
      "label.set_text": {
          uses_context: true,
          args: ["id","text"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_text"]
      },
      "label.set_xloc": {
          uses_context: true,
          args: ["id","x","xloc"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_xloc"]
      },
      "label.set_yloc": {
          uses_context: true,
          args: ["id","yloc"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_yloc"]
      },
      "label.set_color": {
          uses_context: true,
          args: ["id","color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_color"]
      },
      "label.set_style": {
          uses_context: true,
          args: ["id","style"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_style"]
      },
      "label.set_textcolor": {
          uses_context: true,
          args: ["id","textcolor"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_textcolor"]
      },
      "label.set_size": {
          uses_context: true,
          args: ["id","size"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_size"]
      },
      "label.set_text_font_family": {
          uses_context: true,
          args: ["id","text_font_family"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_text_font_family"]
      },
      "label.set_text_formatting": {
          uses_context: true,
          args: ["id","text_formatting"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_text_formatting"]
      },
      "label.set_textalign": {
          uses_context: true,
          args: ["id","textalign"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_textalign"]
      },
      "label.set_tooltip": {
          uses_context: true,
          args: ["id","tooltip"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_tooltip"]
      },
      "label.get_x": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["get_x"]
      },
      "label.get_y": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["get_y"]
      },
      "label.get_text": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["get_text"]
      },
      "label.set_point": {
          uses_context: true,
          args: ["id","point"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_point"]
      },
      "label.set_xy": {
          uses_context: true,
          args: ["id","x","y"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["set_xy"]
      },
      "label.delete": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["delete"]
      },
      "label.all": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["all"]
      },
      "label.copy": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.label["copy"]
      },
      "label.style_none": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_none"]
      },
      "label.style_xcross": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_xcross"]
      },
      "label.style_cross": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_cross"]
      },
      "label.style_triangleup": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_triangleup"]
      },
      "label.style_triangledown": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_triangledown"]
      },
      "label.style_flag": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_flag"]
      },
      "label.style_circle": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_circle"]
      },
      "label.style_arrowup": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_arrowup"]
      },
      "label.style_arrowdown": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_arrowdown"]
      },
      "label.style_label_up": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_up"]
      },
      "label.style_label_down": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_down"]
      },
      "label.style_label_left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_left"]
      },
      "label.style_label_right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_right"]
      },
      "label.style_label_lower_left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_lower_left"]
      },
      "label.style_label_lower_right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_lower_right"]
      },
      "label.style_label_upper_left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_upper_left"]
      },
      "label.style_label_upper_right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_upper_right"]
      },
      "label.style_label_center": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_label_center"]
      },
      "label.style_text_outline": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_text_outline"]
      },
      "label.style_square": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_square"]
      },
      "label.style_diamond": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.label["style_diamond"]
      },
      "box.new": {
          uses_context: true,
          args: ["left","top","right","bottom","border_color","border_width","border_style","extend","xloc","bgcolor","text","text_size","text_color","text_halign","text_valign","text_wrap","text_font_family","force_overlay","text_formatting"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["new"]
      },
      "box.set_left": {
          uses_context: true,
          args: ["id","left"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_left"]
      },
      "box.set_top": {
          uses_context: true,
          args: ["id","top"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_top"]
      },
      "box.set_right": {
          uses_context: true,
          args: ["id","right"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_right"]
      },
      "box.set_bottom": {
          uses_context: true,
          args: ["id","bottom"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_bottom"]
      },
      "box.set_border_width": {
          uses_context: true,
          args: ["id","width"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_border_width"]
      },
      "box.set_border_color": {
          uses_context: true,
          args: ["id","color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_border_color"]
      },
      "box.set_border_style": {
          uses_context: true,
          args: ["id","style"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_border_style"]
      },
      "box.set_extend": {
          uses_context: true,
          args: ["id","extend"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_extend"]
      },
      "box.set_bgcolor": {
          uses_context: true,
          args: ["id","bgcolor"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_bgcolor"]
      },
      "box.set_xloc": {
          uses_context: true,
          args: ["id","left","right","xloc"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_xloc"]
      },
      "box.set_text": {
          uses_context: true,
          args: ["id","text"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_text"]
      },
      "box.set_text_size": {
          uses_context: true,
          args: ["id","text_size"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_text_size"]
      },
      "box.set_text_formatting": {
          uses_context: true,
          args: ["id","text_formatting"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_text_formatting"]
      },
      "box.set_text_color": {
          uses_context: true,
          args: ["id","text_color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_text_color"]
      },
      "box.set_text_halign": {
          uses_context: true,
          args: ["id","text_halign"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_text_halign"]
      },
      "box.set_text_valign": {
          uses_context: true,
          args: ["id","text_valign"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_text_valign"]
      },
      "box.set_text_wrap": {
          uses_context: true,
          args: ["id","text_wrap"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_text_wrap"]
      },
      "box.set_text_font_family": {
          uses_context: true,
          args: ["id","text_font_family"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_text_font_family"]
      },
      "box.get_left": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["get_left"]
      },
      "box.get_top": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["get_top"]
      },
      "box.get_right": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["get_right"]
      },
      "box.get_bottom": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["get_bottom"]
      },
      "box.set_lefttop": {
          uses_context: true,
          args: ["id","left","top"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_lefttop"]
      },
      "box.set_top_left_point": {
          uses_context: true,
          args: ["id","point"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_top_left_point"]
      },
      "box.set_bottom_right_point": {
          uses_context: true,
          args: ["id","point"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_bottom_right_point"]
      },
      "box.set_rightbottom": {
          uses_context: true,
          args: ["id","right","bottom"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["set_rightbottom"]
      },
      "box.delete": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["delete"]
      },
      "box.all": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["all"]
      },
      "box.copy": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.box["copy"]
      },
      "box.style_solid": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.box["style_solid"]
      },
      "box.style_dotted": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.box["style_dotted"]
      },
      "box.style_dashed": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.box["style_dashed"]
      },
      "table.new": {
          uses_context: true,
          args: ["position","columns","rows","bgcolor","frame_color","frame_width","border_color","border_width","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["new"]
      },
      "table.cell": {
          uses_context: true,
          args: ["table_id","column","row","text","width","height","text_color","text_halign","text_valign","text_size","bgcolor","tooltip","text_font_family","text_formatting"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell"]
      },
      "table.cell_set_text_font_family": {
          uses_context: true,
          args: ["table_id","column","row","family"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_text_font_family"]
      },
      "table.cell_set_tooltip": {
          uses_context: true,
          args: ["table_id","column","row","tooltip"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_tooltip"]
      },
      "table.cell_set_text": {
          uses_context: true,
          args: ["table_id","column","row","text"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_text"]
      },
      "table.cell_set_bgcolor": {
          uses_context: true,
          args: ["table_id","column","row","bgcolor"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_bgcolor"]
      },
      "table.cell_set_text_color": {
          uses_context: true,
          args: ["table_id","column","row","text_color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_text_color"]
      },
      "table.cell_set_text_size": {
          uses_context: true,
          args: ["table_id","column","row","text_size"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_text_size"]
      },
      "table.cell_set_text_halign": {
          uses_context: true,
          args: ["table_id","column","row","text_halign"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_text_halign"]
      },
      "table.cell_set_text_valign": {
          uses_context: true,
          args: ["table_id","column","row","text_valign"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_text_valign"]
      },
      "table.cell_set_text_formatting": {
          uses_context: true,
          args: ["table_id","column","row","text_formatting"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_text_formatting"]
      },
      "table.cell_set_width": {
          uses_context: true,
          args: ["table_id","column","row","width"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_width"]
      },
      "table.cell_set_height": {
          uses_context: true,
          args: ["table_id","column","row","height"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["cell_set_height"]
      },
      "table.merge_cells": {
          uses_context: true,
          args: ["table_id","start_column","start_row","end_column","end_row"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["merge_cells"]
      },
      "table.set_position": {
          uses_context: true,
          args: ["id","position"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["set_position"]
      },
      "table.set_bgcolor": {
          uses_context: true,
          args: ["id","bgcolor"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["set_bgcolor"]
      },
      "table.set_border_color": {
          uses_context: true,
          args: ["id","border_color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["set_border_color"]
      },
      "table.set_border_width": {
          uses_context: true,
          args: ["id","border_width"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["set_border_width"]
      },
      "table.set_frame_color": {
          uses_context: true,
          args: ["id","frame_color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["set_frame_color"]
      },
      "table.set_frame_width": {
          uses_context: true,
          args: ["id","frame_width"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["set_frame_width"]
      },
      "table.all": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["all"]
      },
      "table.clear": {
          uses_context: true,
          args: ["id","start_column","start_row","end_column","end_row"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["clear"]
      },
      "table.delete": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.table["delete"]
      },
      "xloc.bar_index": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.xloc["bar_index"]
      },
      "xloc.bar_time": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.xloc["bar_time"]
      },
      "yloc.price": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.yloc["price"]
      },
      "yloc.abovebar": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.yloc["abovebar"]
      },
      "yloc.belowbar": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.yloc["belowbar"]
      },
      "extend.none": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.extend["none"]
      },
      "extend.right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.extend["right"]
      },
      "extend.left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.extend["left"]
      },
      "extend.both": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.extend["both"]
      },
      "position.top_left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["top_left"]
      },
      "position.top_center": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["top_center"]
      },
      "position.top_right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["top_right"]
      },
      "position.middle_left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["middle_left"]
      },
      "position.middle_center": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["middle_center"]
      },
      "position.middle_right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["middle_right"]
      },
      "position.bottom_left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["bottom_left"]
      },
      "position.bottom_center": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["bottom_center"]
      },
      "position.bottom_right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.position["bottom_right"]
      },
      "text.align_left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["align_left"]
      },
      "text.align_center": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["align_center"]
      },
      "text.align_right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["align_right"]
      },
      "text.align_top": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["align_top"]
      },
      "text.align_bottom": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["align_bottom"]
      },
      "text.wrap_auto": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["wrap_auto"]
      },
      "text.wrap_none": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["wrap_none"]
      },
      "text.format_none": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["format_none"]
      },
      "text.format_bold": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["format_bold"]
      },
      "text.format_italic": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: drawings.text["format_italic"]
      },
      "polyline.new": {
          uses_context: true,
          args: ["points","curved","closed","xloc","line_color","fill_color","line_style","line_width","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.polyline["new"]
      },
      "polyline.delete": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.polyline["delete"]
      },
      "polyline.all": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.polyline["all"]
      },
      "linefill.new": {
          uses_context: true,
          args: ["line1","line2","color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.linefill["new"]
      },
      "linefill.set_color": {
          uses_context: true,
          args: ["id","color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.linefill["set_color"]
      },
      "linefill.get_line1": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.linefill["get_line1"]
      },
      "linefill.get_line2": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.linefill["get_line2"]
      },
      "linefill.delete": {
          uses_context: true,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.linefill["delete"]
      },
      "linefill.all": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: drawings.linefill["all"]
      },
      "runtime.error": {
          uses_context: true,
          args: ["message"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: errors.runtime["error"]
      },
      "font.family_default": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: font.font["family_default"]
      },
      "font.family_monospace": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: font.font["family_monospace"]
      },
      "request.footprint": {
          uses_context: true,
          args: ["ticks_per_row","va_percent","imbalance_percent"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.request["footprint"]
      },
      "footprint.total_volume": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.footprint["total_volume"]
      },
      "footprint.buy_volume": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.footprint["buy_volume"]
      },
      "footprint.sell_volume": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.footprint["sell_volume"]
      },
      "footprint.delta": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.footprint["delta"]
      },
      "footprint.poc": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.footprint["poc"]
      },
      "footprint.vah": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.footprint["vah"]
      },
      "footprint.val": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.footprint["val"]
      },
      "footprint.rows": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.footprint["rows"]
      },
      "volume_row.up_price": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.volume_row["up_price"]
      },
      "volume_row.down_price": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.volume_row["down_price"]
      },
      "volume_row.buy_volume": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.volume_row["buy_volume"]
      },
      "volume_row.sell_volume": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.volume_row["sell_volume"]
      },
      "volume_row.total_volume": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.volume_row["total_volume"]
      },
      "volume_row.delta": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.volume_row["delta"]
      },
      "volume_row.has_buy_imbalance": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.volume_row["has_buy_imbalance"]
      },
      "volume_row.has_sell_imbalance": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: footprint.volume_row["has_sell_imbalance"]
      },
      "format.inherit": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: format.format["inherit"]
      },
      "format.mintick": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: format.format["mintick"]
      },
      "format.percent": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: format.format["percent"]
      },
      "format.price": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: format.format["price"]
      },
      "format.volume": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: format.format["volume"]
      },
      "FORMAT_PREFIX": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: format.FORMAT_PREFIX
      },
      "input": {
          uses_context: true,
          args: ["defval","title","type","minval","maxval","confirm","step","options","tooltip","inline","group","display","active"],
          is_getter: false,
          returns: {"kind":"series","type":"float (or int/bool depending on type)"},
          is_value: false,
          ref: input.input
      },
      "integer": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: input.integer
      },
      "float": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: input.float
      },
      "bool": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: input.bool
      },
      "string": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: input.string
      },
      "source": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: input.source
      },
      "resolution": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: input.resolution
      },
      "session": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: input.session
      },
      "symbol": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: input.symbol
      },
      "input.int": {
          uses_context: true,
          args: ["defval","title","minval","maxval","step","tooltip","inline","group","confirm","display","options","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["int"]
      },
      "input.float": {
          uses_context: true,
          args: ["defval","title","minval","maxval","step","tooltip","inline","group","confirm","display","options","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["float"]
      },
      "input.bool": {
          uses_context: true,
          args: ["defval","title","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["bool"]
      },
      "input.string": {
          uses_context: true,
          args: ["defval","title","options","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["string"]
      },
      "input.color": {
          uses_context: true,
          args: ["defval","title","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["color"]
      },
      "input.timeframe": {
          uses_context: true,
          args: ["defval","title","options","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["timeframe"]
      },
      "input.session": {
          uses_context: true,
          args: ["defval","title","options","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["session"]
      },
      "input.symbol": {
          uses_context: true,
          args: ["defval","title","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["symbol"]
      },
      "input.source": {
          uses_context: true,
          args: ["defval","title","tooltip","inline","group","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["source"]
      },
      "input.time": {
          uses_context: true,
          args: ["defval","title","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["time"]
      },
      "input.price": {
          uses_context: true,
          args: ["defval","title","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["price"]
      },
      "input.text_area": {
          uses_context: true,
          args: ["defval","title","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["text_area"]
      },
      "input.enum": {
          uses_context: true,
          args: ["defval","title","options","tooltip","inline","group","confirm","display","active"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: inputs.input["enum"]
      },
      "math.pi": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: late_members.math["pi"]
      },
      "math.e": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: late_members.math["e"]
      },
      "math.phi": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: late_members.math["phi"]
      },
      "math.rphi": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: late_members.math["rphi"]
      },
      "ta.pivot_point_levels": {
          uses_context: true,
          args: ["type","anchor","developing"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: late_members.ta["pivot_point_levels"]
      },
      "ta.rci": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: late_members.ta["rci"]
      },
      "ta.max": {
          uses_context: true,
          args: ["source"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: late_members.ta["max"]
      },
      "ta.min": {
          uses_context: true,
          args: ["source"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: late_members.ta["min"]
      },
      "ticker.standard": {
          uses_context: false,
          args: ["symbol"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: late_members.ticker["standard"]
      },
      "ticker.inherit": {
          uses_context: false,
          args: ["tickerid","from_tickerid"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: late_members.ticker["inherit"]
      },
      "ticker.modify": {
          uses_context: false,
          args: ["tickerid","session","adjustment","backadjustment","settlement_as_close","rest"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: late_members.ticker["modify"]
      },
      "log.info": {
          uses_context: true,
          args: ["message","args"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: logging.log["info"]
      },
      "log.warning": {
          uses_context: true,
          args: ["message","args"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: logging.log["warning"]
      },
      "log.error": {
          uses_context: true,
          args: ["message","args"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: logging.log["error"]
      },
      "map.new": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["new"]
      },
      "map.get": {
          uses_context: false,
          args: ["id","k"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["get"]
      },
      "map.contains": {
          uses_context: false,
          args: ["id","k"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["contains"]
      },
      "map.size": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["size"]
      },
      "map.put": {
          uses_context: false,
          args: ["id","k","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["put"]
      },
      "map.put_all": {
          uses_context: false,
          args: ["id","id2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["put_all"]
      },
      "map.remove": {
          uses_context: false,
          args: ["id","k"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["remove"]
      },
      "map.clear": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["clear"]
      },
      "map.keys": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["keys"]
      },
      "map.values": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["values"]
      },
      "map.copy": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: maps.map["copy"]
      },
      "random": {
          uses_context: true,
          args: ["min","max","seed"],
          is_getter: false,
          returns: {"kind":"scalar","type":"float} A pseudo-random value in [min, max)."},
          is_value: false,
          ref: math.random
      },
      "todegrees": {
          uses_context: false,
          args: ["radians"],
          is_getter: false,
          returns: {"kind":"scalar","type":"float} The angle in degrees."},
          is_value: false,
          ref: math.todegrees
      },
      "toradians": {
          uses_context: false,
          args: ["degrees"],
          is_getter: false,
          returns: {"kind":"scalar","type":"float} The angle in radians."},
          is_value: false,
          ref: math.toradians
      },
      "round_to_mintick": {
          uses_context: true,
          args: ["number"],
          is_getter: false,
          returns: {"kind":"scalar","type":"float} `x` rounded to the nearest multiple of the mintick."},
          is_value: false,
          ref: math.round_to_mintick
      },
      "matrix.new": {
          uses_context: false,
          args: ["rows","columns","initial_value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["new"]
      },
      "matrix.rows": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["rows"]
      },
      "matrix.columns": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["columns"]
      },
      "matrix.elements_count": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["elements_count"]
      },
      "matrix.is_square": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_square"]
      },
      "matrix.is_zero": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_zero"]
      },
      "matrix.is_binary": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_binary"]
      },
      "matrix.is_identity": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_identity"]
      },
      "matrix.is_diagonal": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_diagonal"]
      },
      "matrix.is_antidiagonal": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_antidiagonal"]
      },
      "matrix.is_triangular": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_triangular"]
      },
      "matrix.is_symmetric": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_symmetric"]
      },
      "matrix.is_antisymmetric": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["is_antisymmetric"]
      },
      "matrix.get": {
          uses_context: false,
          args: ["id","row","column"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["get"]
      },
      "matrix.set": {
          uses_context: false,
          args: ["id","row","column","value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["set"]
      },
      "matrix.row": {
          uses_context: false,
          args: ["id","row"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["row"]
      },
      "matrix.col": {
          uses_context: false,
          args: ["id","column"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["col"]
      },
      "matrix.add_row": {
          uses_context: false,
          args: ["id","row","array_id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["add_row"]
      },
      "matrix.add_col": {
          uses_context: false,
          args: ["id","column","array_id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["add_col"]
      },
      "matrix.remove_row": {
          uses_context: false,
          args: ["id","row"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["remove_row"]
      },
      "matrix.remove_col": {
          uses_context: false,
          args: ["id","column"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["remove_col"]
      },
      "matrix.swap_rows": {
          uses_context: false,
          args: ["id","row1","row2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["swap_rows"]
      },
      "matrix.swap_columns": {
          uses_context: false,
          args: ["id","column1","column2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["swap_columns"]
      },
      "matrix.fill": {
          uses_context: false,
          args: ["id","value","from_row","to_row","from_column","to_column"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["fill"]
      },
      "matrix.reverse": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["reverse"]
      },
      "matrix.copy": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["copy"]
      },
      "matrix.transpose": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["transpose"]
      },
      "matrix.submatrix": {
          uses_context: false,
          args: ["id","from_row","to_row","from_column","to_column"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["submatrix"]
      },
      "matrix.reshape": {
          uses_context: false,
          args: ["id","rows","columns"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["reshape"]
      },
      "matrix.concat": {
          uses_context: false,
          args: ["id1","id2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["concat"]
      },
      "matrix.sum": {
          uses_context: false,
          args: ["id1","id2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["sum"]
      },
      "matrix.diff": {
          uses_context: false,
          args: ["id1","id2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["diff"]
      },
      "matrix.mult": {
          uses_context: false,
          args: ["id1","id2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["mult"]
      },
      "matrix.pow": {
          uses_context: false,
          args: ["id","power"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["pow"]
      },
      "matrix.eigenvectors": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["eigenvectors"]
      },
      "matrix.eigenvalues": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["eigenvalues"]
      },
      "matrix.det": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["det"]
      },
      "matrix.inv": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["inv"]
      },
      "matrix.kron": {
          uses_context: false,
          args: ["id1","id2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["kron"]
      },
      "matrix.rank": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["rank"]
      },
      "matrix.pinv": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["pinv"]
      },
      "matrix.trace": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["trace"]
      },
      "matrix.avg": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["avg"]
      },
      "matrix.max": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["max"]
      },
      "matrix.min": {
          uses_context: false,
          args: ["id"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["min"]
      },
      "matrix.sort": {
          uses_context: true,
          args: ["id","column","order","sort_field"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: matrix.matrix["sort"]
      },
      "MATRIX_TAG": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: matrix.MATRIX_TAG
      },
      "security": {
          uses_context: true,
          args: ["symbol","resolution","expression","gaps","lookahead","ignore_invalid_symbol","currency","calc_bars_count"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: mtf.security
      },
      "requestKey": {
          uses_context: false,
          args: ["parts"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.requestKey
      },
      "request.financial": {
          uses_context: true,
          args: ["symbol","financial_id","period","gaps","ignore_invalid_symbol","currency"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["financial"]
      },
      "request.dividends": {
          uses_context: true,
          args: ["ticker","field","rest"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["dividends"]
      },
      "request.splits": {
          uses_context: true,
          args: ["ticker","field","rest"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["splits"]
      },
      "request.earnings": {
          uses_context: true,
          args: ["ticker","field","rest"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["earnings"]
      },
      "request.security_lower_tf": {
          uses_context: true,
          args: ["symbol","timeframe","expression","ignore_invalid_symbol","currency","ignore_invalid_timeframe","calc_bars_count"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["security_lower_tf"]
      },
      "request.quandl": {
          uses_context: true,
          args: ["ticker","gaps","index"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["quandl"]
      },
      "request.currency_rate": {
          uses_context: true,
          args: ["from","to"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["currency_rate"]
      },
      "request.economic": {
          uses_context: true,
          args: ["country_code","field","gaps"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["economic"]
      },
      "request.seed": {
          uses_context: true,
          args: ["source","symbol","expression","rest"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.request["seed"]
      },
      "dividends.gross": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.dividends["gross"]
      },
      "dividends.net": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.dividends["net"]
      },
      "dividends.future_amount": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.dividends["future_amount"]
      },
      "dividends.future_ex_date": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.dividends["future_ex_date"]
      },
      "dividends.future_pay_date": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.dividends["future_pay_date"]
      },
      "splits.numerator": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.splits["numerator"]
      },
      "splits.denominator": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.splits["denominator"]
      },
      "earnings.actual": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.earnings["actual"]
      },
      "earnings.estimate": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.earnings["estimate"]
      },
      "earnings.standardized": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.earnings["standardized"]
      },
      "earnings.future_time": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.earnings["future_time"]
      },
      "earnings.future_eps": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.earnings["future_eps"]
      },
      "earnings.future_revenue": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.earnings["future_revenue"]
      },
      "earnings.future_period_end_time": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: request.earnings["future_period_end_time"]
      },
      "backadjustment.inherit": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.backadjustment["inherit"]
      },
      "backadjustment.on": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.backadjustment["on"]
      },
      "backadjustment.off": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.backadjustment["off"]
      },
      "settlement_as_close.inherit": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.settlement_as_close["inherit"]
      },
      "settlement_as_close.on": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.settlement_as_close["on"]
      },
      "settlement_as_close.off": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.settlement_as_close["off"]
      },
      "adjustment.none": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.adjustment["none"]
      },
      "adjustment.splits": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.adjustment["splits"]
      },
      "adjustment.dividends": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: request.adjustment["dividends"]
      },
      "scale.right": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: scale.right
      },
      "scale.left": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: scale.left
      },
      "scale.none": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: scale.none
      },
      "session.regular": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: session.session["regular"]
      },
      "session.extended": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: session.session["extended"]
      },
      "session.ismarket": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: session.session["ismarket"]
      },
      "session.ispremarket": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: session.session["ispremarket"]
      },
      "session.ispostmarket": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: session.session["ispostmarket"]
      },
      "session.isfirstbar": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: session.session["isfirstbar"]
      },
      "session.isfirstbar_regular": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: session.session["isfirstbar_regular"]
      },
      "session.islastbar": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: session.session["islastbar"]
      },
      "session.islastbar_regular": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: session.session["islastbar_regular"]
      },
      "hl2": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: sources.hl2
      },
      "hlc3": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: sources.hlc3
      },
      "ohlc4": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: sources.ohlc4
      },
      "hlcc4": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} The double-weighted close average."},
          is_value: false,
          ref: sources.hlcc4
      },
      "tonumber": {
          uses_context: false,
          args: ["string"],
          is_getter: false,
          returns: {"kind":"scalar","type":"float"},
          is_value: false,
          ref: str.tonumber
      },
      "str.tostring": {
          uses_context: true,
          args: ["value","format"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["tostring"]
      },
      "str.format": {
          uses_context: false,
          args: ["formatString","args"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["format"]
      },
      "str.length": {
          uses_context: false,
          args: ["string"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["length"]
      },
      "str.contains": {
          uses_context: false,
          args: ["source","str"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["contains"]
      },
      "str.startswith": {
          uses_context: false,
          args: ["source","str"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["startswith"]
      },
      "str.endswith": {
          uses_context: false,
          args: ["source","str"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["endswith"]
      },
      "str.pos": {
          uses_context: false,
          args: ["source","str"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["pos"]
      },
      "str.substring": {
          uses_context: false,
          args: ["source","begin_pos","end_pos"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["substring"]
      },
      "str.replace_all": {
          uses_context: false,
          args: ["source","target","replacement"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["replace_all"]
      },
      "str.replace": {
          uses_context: false,
          args: ["source","target","replacement","occurrence"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["replace"]
      },
      "str.trim": {
          uses_context: false,
          args: ["string"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["trim"]
      },
      "str.format_time": {
          uses_context: true,
          args: ["time","format","timezone"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["format_time"]
      },
      "str.upper": {
          uses_context: false,
          args: ["source"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["upper"]
      },
      "str.lower": {
          uses_context: false,
          args: ["source"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["lower"]
      },
      "str.split": {
          uses_context: false,
          args: ["string","separator"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["split"]
      },
      "str.repeat": {
          uses_context: false,
          args: ["string","repeat","separator"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["repeat"]
      },
      "str.match": {
          uses_context: false,
          args: ["source","regex"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: str.str["match"]
      },
      "strategy.order": {
          uses_context: true,
          args: ["id","dir","qty","limit","stop","oca_name","oca_type","comment","when","alert_message"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.order
      },
      "strategy.entry": {
          uses_context: true,
          args: ["id","direction","qty","limit","stop","oca_name","oca_type","comment","when","alert_message"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.entry
      },
      "strategy.close": {
          uses_context: true,
          args: ["id","when","comment","qty","qty_percent","alert_message","immediately","disable_alert"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.close
      },
      "strategy.close_all": {
          uses_context: true,
          args: ["comment","when","alert_message","immediately","disable_alert"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.close_all
      },
      "strategy.cancel": {
          uses_context: true,
          args: ["id","when"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.cancel
      },
      "strategy.cancel_all": {
          uses_context: true,
          args: ["when"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.cancel_all
      },
      "strategy.exit": {
          uses_context: true,
          args: ["id","from_entry","qty","qty_percent","profit","limit","loss","stop","trail_price","trail_points","trail_offset","oca_name","comment","when","alert_message","comment_profit","comment_loss","comment_trailing"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.exit
      },
      "strategy.processPendingOrders": {
          uses_context: true,
          args: ["high","low"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.processPendingOrders
      },
      "strategy.max_contracts_held_all": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.max_contracts_held_all
      },
      "strategy.max_contracts_held_long": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.max_contracts_held_long
      },
      "strategy.max_contracts_held_short": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.max_contracts_held_short
      },
      "strategy.position_size": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.position_size
      },
      "strategy.opentrades": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.opentrades
      },
      "strategy.max_drawdown": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.max_drawdown
      },
      "strategy.max_drawdown_percent": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.max_drawdown_percent
      },
      "strategy.max_runup": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.max_runup
      },
      "strategy.max_runup_percent": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.max_runup_percent
      },
      "strategy.convert_to_symbol": {
          uses_context: false,
          args: ["value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.convert_to_symbol
      },
      "strategy.convert_to_account": {
          uses_context: false,
          args: ["value"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.convert_to_account
      },
      "strategy.default_entry_qty": {
          uses_context: true,
          args: ["fill_price"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.default_entry_qty
      },
      "strategy.margin_liquidation_price": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.margin_liquidation_price
      },
      "strategy.equity": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.equity
      },
      "strategy.position_avg_price": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.position_avg_price
      },
      "strategy.position_entry_name": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.position_entry_name
      },
      "strategy.closedtrades": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.closedtrades
      },
      "strategy.netprofit": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.netprofit
      },
      "strategy.openprofit": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.openprofit
      },
      "strategy.grossprofit": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.grossprofit
      },
      "strategy.grossloss": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.grossloss
      },
      "strategy.initial_capital": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.initial_capital
      },
      "strategy.wintrades": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.wintrades
      },
      "strategy.losstrades": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.losstrades
      },
      "strategy.eventrades": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.eventrades
      },
      "strategy.avg_winning_trade": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.avg_winning_trade
      },
      "strategy.avg_losing_trade": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.avg_losing_trade
      },
      "strategy.avg_trade_percent": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.avg_trade_percent
      },
      "strategy.openprofit_percent": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.openprofit_percent
      },
      "strategy.avg_trade": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.avg_trade
      },
      "strategy.netprofit_percent": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.netprofit_percent
      },
      "strategy.grossprofit_percent": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.grossprofit_percent
      },
      "strategy.grossloss_percent": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.grossloss_percent
      },
      "strategy.account_currency": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.account_currency
      },
      "strategy.commission.percent": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.commission["percent"]
      },
      "strategy.commission.cash_per_contract": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.commission["cash_per_contract"]
      },
      "strategy.commission.cash_per_order": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.commission["cash_per_order"]
      },
      "strategy.direction.long": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.direction["long"]
      },
      "strategy.direction.short": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.direction["short"]
      },
      "strategy.direction.all": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.direction["all"]
      },
      "strategy.oca.cancel": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.oca["cancel"]
      },
      "strategy.oca.reduce": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.oca["reduce"]
      },
      "strategy.oca.none": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.oca["none"]
      },
      "strategy.risk.max_intraday_loss": {
          uses_context: true,
          args: ["value","type"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.risk["max_intraday_loss"]
      },
      "strategy.risk.max_intraday_filled_orders": {
          uses_context: true,
          args: ["count"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.risk["max_intraday_filled_orders"]
      },
      "strategy.risk.max_drawdown": {
          uses_context: true,
          args: ["value","type"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.risk["max_drawdown"]
      },
      "strategy.risk.max_cons_loss_days": {
          uses_context: true,
          args: ["count"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.risk["max_cons_loss_days"]
      },
      "strategy.risk.max_position_size": {
          uses_context: true,
          args: ["size"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.risk["max_position_size"]
      },
      "strategy.risk.allow_entry_in": {
          uses_context: true,
          args: ["dir"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: strategy.risk["allow_entry_in"]
      },
      "strategy.long": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.long
      },
      "strategy.short": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.short
      },
      "strategy.fixed": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.fixed
      },
      "strategy.cash": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.cash
      },
      "strategy.percent_of_equity": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: strategy.percent_of_equity
      },
      "syminfo.ticker": {
          uses_context: true,
          args: ["symbol"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["ticker"]
      },
      "syminfo.tickerid": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["tickerid"]
      },
      "syminfo.basecurrency": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["basecurrency"]
      },
      "syminfo.currency": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["currency"]
      },
      "syminfo.description": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["description"]
      },
      "syminfo.mintick": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["mintick"]
      },
      "syminfo.pointvalue": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["pointvalue"]
      },
      "syminfo.prefix": {
          uses_context: true,
          args: ["symbol"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["prefix"]
      },
      "syminfo.root": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["root"]
      },
      "syminfo.session": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["session"]
      },
      "syminfo.timezone": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["timezone"]
      },
      "syminfo.type": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["type"]
      },
      "syminfo.pricescale": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["pricescale"]
      },
      "syminfo.minmove": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["minmove"]
      },
      "syminfo.sector": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["sector"]
      },
      "syminfo.industry": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["industry"]
      },
      "syminfo.country": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["country"]
      },
      "syminfo.expiration_date": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["expiration_date"]
      },
      "syminfo.volumetype": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["volumetype"]
      },
      "syminfo.shares_outstanding_float": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["shares_outstanding_float"]
      },
      "syminfo.shares_outstanding_total": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["shares_outstanding_total"]
      },
      "syminfo.employees": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["employees"]
      },
      "syminfo.shareholders": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["shareholders"]
      },
      "syminfo.recommendations_buy": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["recommendations_buy"]
      },
      "syminfo.recommendations_buy_strong": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["recommendations_buy_strong"]
      },
      "syminfo.recommendations_date": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["recommendations_date"]
      },
      "syminfo.recommendations_hold": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["recommendations_hold"]
      },
      "syminfo.recommendations_sell": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["recommendations_sell"]
      },
      "syminfo.recommendations_sell_strong": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["recommendations_sell_strong"]
      },
      "syminfo.recommendations_total": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["recommendations_total"]
      },
      "syminfo.target_price_average": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["target_price_average"]
      },
      "syminfo.target_price_date": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["target_price_date"]
      },
      "syminfo.target_price_estimates": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["target_price_estimates"]
      },
      "syminfo.target_price_high": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["target_price_high"]
      },
      "syminfo.target_price_low": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["target_price_low"]
      },
      "syminfo.target_price_median": {
          uses_context: false,
          args: ["ctx"],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: syminfo.syminfo["target_price_median"]
      },
      "sma": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.sma
      },
      "ema": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.ema
      },
      "rma": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.rma
      },
      "wma": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.wma
      },
      "vwma": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.vwma
      },
      "swma": {
          uses_context: true,
          args: ["source"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.swma
      },
      "trix": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.trix
      },
      "rsi": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.rsi
      },
      "macd": {
          uses_context: true,
          args: ["source","fastlen","slowlen","siglen"],
          is_getter: false,
          returns: {"kind":"tuple","itemTypes":[{"kind":"series","type":"series float"},{"kind":"series","type":"series float"},{"kind":"series","type":"series float"}]},
          is_value: false,
          ref: ta.macd
      },
      "mom": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.mom
      },
      "bb": {
          uses_context: true,
          args: ["source","length","mult"],
          is_getter: false,
          returns: {"kind":"tuple","itemTypes":[{"kind":"series","type":"series float"},{"kind":"series","type":"series float"},{"kind":"series","type":"series float"}]},
          is_value: false,
          ref: ta.bb
      },
      "cci": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.cci
      },
      "cross": {
          uses_context: true,
          args: ["source1","source2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"bool"},
          is_value: false,
          ref: ta.cross
      },
      "crossover": {
          uses_context: true,
          args: ["source1","source2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"bool"},
          is_value: false,
          ref: ta.crossover
      },
      "crossunder": {
          uses_context: true,
          args: ["source1","source2"],
          is_getter: false,
          returns: {"kind":"scalar","type":"bool"},
          is_value: false,
          ref: ta.crossunder
      },
      "highest": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.highest
      },
      "lowest": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.lowest
      },
      "highestbars": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"int"},
          is_value: false,
          ref: ta.highestbars
      },
      "lowestbars": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"int"},
          is_value: false,
          ref: ta.lowestbars
      },
      "stoch": {
          uses_context: true,
          args: ["source","high","low","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.stoch
      },
      "valuewhen": {
          uses_context: true,
          args: ["condition","source","occurrence"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.valuewhen
      },
      "barssince": {
          uses_context: true,
          args: ["condition"],
          is_getter: false,
          returns: {"kind":"series","type":"int"},
          is_value: false,
          ref: ta.barssince
      },
      "atr": {
          uses_context: true,
          args: ["length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.atr
      },
      "vwap": {
          uses_context: true,
          args: ["source","anchor","stdev_mult"],
          is_getter: true,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.vwap
      },
      "linreg": {
          uses_context: true,
          args: ["source","length","offset"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.linreg
      },
      "sar": {
          uses_context: true,
          args: ["start","inc","max"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.sar
      },
      "cum": {
          uses_context: true,
          args: ["source"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.cum
      },
      "roc": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.roc
      },
      "change": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.change
      },
      "offset": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.offset
      },
      "falling": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"bool"},
          is_value: false,
          ref: ta.falling
      },
      "rising": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"bool"},
          is_value: false,
          ref: ta.rising
      },
      "dev": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.dev
      },
      "variance": {
          uses_context: true,
          args: ["source","length","biased"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.variance
      },
      "stdev": {
          uses_context: true,
          args: ["source","length","biased"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.stdev
      },
      "correlation": {
          uses_context: true,
          args: ["source1","source2","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.correlation
      },
      "percentrank": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.percentrank
      },
      "wpr": {
          uses_context: true,
          args: ["length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.wpr
      },
      "mfi": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.mfi
      },
      "alma": {
          uses_context: true,
          args: ["source","length","offset","sigma"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.alma
      },
      "cog": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.cog
      },
      "tsi": {
          uses_context: true,
          args: ["source","longLen","shortLen"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.tsi
      },
      "pivothigh": {
          uses_context: true,
          args: ["source","leftbars","rightbars"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.pivothigh
      },
      "pivotlow": {
          uses_context: true,
          args: ["source","leftbars","rightbars"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.pivotlow
      },
      "tr": {
          uses_context: true,
          args: ["handle_na"],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} The bar's true range."},
          is_value: false,
          ref: ta.tr
      },
      "accdist": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} cum(close == high and close == low or high == low ? 0 : ((2 * close - low - high) / (high - low)) * volume)"},
          is_value: false,
          ref: ta.accdist
      },
      "iii": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} (2 * close - high - low) / (high - low) * volume"},
          is_value: false,
          ref: ta.iii
      },
      "nvi": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} The index, moved by the close's percentage change on bars whose volume fell."},
          is_value: false,
          ref: ta.nvi
      },
      "obv": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} cum(sign(change(close)) * volume)"},
          is_value: false,
          ref: ta.obv
      },
      "pvi": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} The index, moved by the close's percentage change on bars whose volume rose."},
          is_value: false,
          ref: ta.pvi
      },
      "pvt": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} cum(change(close) / close[1] * volume)"},
          is_value: false,
          ref: ta.pvt
      },
      "wad": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} cum of close - min(low, close[1]) on up bars, close - max(high, close[1]) on down bars"},
          is_value: false,
          ref: ta.wad
      },
      "wvad": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} (close - open) / (high - low) * volume"},
          is_value: false,
          ref: ta.wvad
      },
      "sum": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.sum
      },
      "fixnan": {
          uses_context: true,
          args: ["x"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.fixnan
      },
      "percentile_nearest_rank": {
          uses_context: true,
          args: ["source","length","percentage"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.percentile_nearest_rank
      },
      "percentile_linear_interpolation": {
          uses_context: true,
          args: ["source","length","percentage"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.percentile_linear_interpolation
      },
      "bbw": {
          uses_context: true,
          args: ["source","length","mult"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.bbw
      },
      "kc": {
          uses_context: true,
          args: ["source","length","mult","useTrueRange"],
          is_getter: false,
          returns: {"kind":"tuple","itemTypes":[{"kind":"series","type":"float"},{"kind":"series","type":"float"},{"kind":"series","type":"float"}]},
          is_value: false,
          ref: ta.kc
      },
      "kcw": {
          uses_context: true,
          args: ["source","length","mult","useTrueRange"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.kcw
      },
      "hma": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.hma
      },
      "cmo": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.cmo
      },
      "dmi": {
          uses_context: true,
          args: ["diLength","adxSmoothing"],
          is_getter: false,
          returns: {"kind":"tuple","itemTypes":[{"kind":"series","type":"float"},{"kind":"series","type":"float"},{"kind":"series","type":"float"}]},
          is_value: false,
          ref: ta.dmi
      },
      "supertrend": {
          uses_context: true,
          args: ["factor","atrPeriod"],
          is_getter: false,
          returns: {"kind":"tuple","itemTypes":[{"kind":"series","type":"float"},{"kind":"series","type":"float"}]},
          is_value: false,
          ref: ta.supertrend
      },
      "range": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.range
      },
      "median": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.median
      },
      "mode": {
          uses_context: true,
          args: ["source","length"],
          is_getter: false,
          returns: {"kind":"series","type":"float"},
          is_value: false,
          ref: ta.mode
      },
      "timestamp": {
          uses_context: true,
          args: ["timezone","year","month","day","hour","minute","second","dateString"],
          is_getter: false,
          returns: {"kind":"scalar","type":"UNIX timestamp in milliseconds, or na."},
          is_value: false,
          ref: time.timestamp
      },
      "year": {
          uses_context: true,
          args: ["time","timezone"],
          is_getter: true,
          returns: {"kind":"scalar","type":"int} The year of `time` in `timezone`."},
          is_value: false,
          ref: time.year
      },
      "month": {
          uses_context: true,
          args: ["time","timezone"],
          is_getter: true,
          returns: {"kind":"scalar","type":"int} The month of `time` in `timezone`."},
          is_value: false,
          ref: time.month
      },
      "dayofmonth": {
          uses_context: true,
          args: ["time","timezone"],
          is_getter: true,
          returns: {"kind":"scalar","type":"int} The day of the month of `time` in `timezone`."},
          is_value: false,
          ref: time.dayofmonth
      },
      "dayofweek": {
          uses_context: true,
          args: ["time","timezone"],
          is_getter: true,
          returns: {"kind":"scalar","type":"int} The day of the week of `time` in `timezone`."},
          is_value: false,
          ref: time.dayofweek
      },
      "hour": {
          uses_context: true,
          args: ["time","timezone"],
          is_getter: true,
          returns: {"kind":"scalar","type":"int} The hour of `time` in `timezone`."},
          is_value: false,
          ref: time.hour
      },
      "minute": {
          uses_context: true,
          args: ["time","timezone"],
          is_getter: true,
          returns: {"kind":"scalar","type":"int} The minute of `time` in `timezone`."},
          is_value: false,
          ref: time.minute
      },
      "second": {
          uses_context: true,
          args: ["time","timezone"],
          is_getter: true,
          returns: {"kind":"scalar","type":"int} The second of `time` in `timezone`."},
          is_value: false,
          ref: time.second
      },
      "weekofyear": {
          uses_context: true,
          args: ["time","timezone"],
          is_getter: true,
          returns: {"kind":"scalar","type":"int} The week of the year of `time` in `timezone`."},
          is_value: false,
          ref: time.weekofyear
      },
      "time": {
          uses_context: true,
          args: ["resolution","session","timezone","bars_back","timeframe_bars_back"],
          is_getter: false,
          returns: {"kind":"scalar","type":"float} The bar's UNIX time in ms, or na."},
          is_value: false,
          ref: time.time
      },
      "time_close": {
          uses_context: true,
          args: ["resolution","session","timezone","bars_back","timeframe_bars_back"],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} The bar's closing UNIX time in ms, or na."},
          is_value: false,
          ref: time.time_close
      },
      "time_tradingday": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"float} UNIX time of the trading day's start, in ms."},
          is_value: false,
          ref: time.time_tradingday
      },
      "strategy.opentrades.entry_price": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["entry_price"]
      },
      "strategy.opentrades.entry_bar_index": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["entry_bar_index"]
      },
      "strategy.opentrades.entry_id": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["entry_id"]
      },
      "strategy.opentrades.profit": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["profit"]
      },
      "strategy.opentrades.size": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["size"]
      },
      "strategy.opentrades.max_drawdown": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["max_drawdown"]
      },
      "strategy.opentrades.max_runup": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["max_runup"]
      },
      "strategy.opentrades.max_drawdown_percent": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["max_drawdown_percent"]
      },
      "strategy.opentrades.max_runup_percent": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["max_runup_percent"]
      },
      "strategy.opentrades.profit_percent": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["profit_percent"]
      },
      "strategy.opentrades.entry_time": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["entry_time"]
      },
      "strategy.opentrades.commission": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["commission"]
      },
      "strategy.opentrades.entry_comment": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["opentrades"]["entry_comment"]
      },
      "strategy.closedtrades.first_index": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["first_index"]
      },
      "strategy.closedtrades.entry_price": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["entry_price"]
      },
      "strategy.closedtrades.exit_price": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["exit_price"]
      },
      "strategy.closedtrades.entry_id": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["entry_id"]
      },
      "strategy.closedtrades.exit_id": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["exit_id"]
      },
      "strategy.closedtrades.exit_comment": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["exit_comment"]
      },
      "strategy.closedtrades.commission": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["commission"]
      },
      "strategy.closedtrades.entry_bar_index": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["entry_bar_index"]
      },
      "strategy.closedtrades.exit_bar_index": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["exit_bar_index"]
      },
      "strategy.closedtrades.profit": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["profit"]
      },
      "strategy.closedtrades.size": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["size"]
      },
      "strategy.closedtrades.max_drawdown": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["max_drawdown"]
      },
      "strategy.closedtrades.max_runup": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["max_runup"]
      },
      "strategy.closedtrades.max_drawdown_percent": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["max_drawdown_percent"]
      },
      "strategy.closedtrades.max_runup_percent": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["max_runup_percent"]
      },
      "strategy.closedtrades.profit_percent": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["profit_percent"]
      },
      "strategy.closedtrades.entry_time": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["entry_time"]
      },
      "strategy.closedtrades.exit_time": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["exit_time"]
      },
      "strategy.closedtrades.entry_comment": {
          uses_context: true,
          args: ["trade_num"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: trades.strategy["closedtrades"]["entry_comment"]
      },
      "plot": {
          uses_context: true,
          args: ["series","title","color","linewidth","style","transp","trackprice","histbase","offset","join","editable","show_last","display","format","precision","force_overlay","linestyle"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.plot
      },
      "plotshape": {
          uses_context: true,
          args: ["series","title","style","location","color","transp","offset","text","textcolor","editable","size","show_last","display","format","precision","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.plotshape
      },
      "plotchar": {
          uses_context: true,
          args: ["series","title","char","location","color","transp","offset","text","textcolor","editable","size","show_last","display","format","precision","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.plotchar
      },
      "hline": {
          uses_context: true,
          args: ["price","title","color","linestyle","linewidth","editable","display","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.hline
      },
      "plotbar": {
          uses_context: true,
          args: ["open","high","low","close","title","color","transp","editable","show_last","display","format","precision","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.plotbar
      },
      "plotcandle": {
          uses_context: true,
          args: ["open","high","low","close","title","color","transp","wickcolor","editable","show_last","bordercolor","display","format","precision","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.plotcandle
      },
      "plotarrow": {
          uses_context: true,
          args: ["series","title","colorup","colordown","transp","offset","minheight","maxheight","editable","show_last","display","format","precision","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.plotarrow
      },
      "bgcolor": {
          uses_context: true,
          args: ["color","transp","offset","editable","show_last","title","display","force_overlay"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.bgcolor
      },
      "barcolor": {
          uses_context: true,
          args: ["color","offset","editable","show_last","title","display"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.barcolor
      },
      "fill": {
          uses_context: true,
          args: ["plot1","plot2","color","title","editable","fillgaps","transp","display","force_overlay","show_last","top_value","bottom_value","top_color","bottom_color"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.fill
      },
      "color": {
          uses_context: false,
          args: ["col","transp"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.color
      },
      "tickerid": {
          uses_context: false,
          args: ["prefix","ticker","session","adjustment","backadjustment","settlement_as_close"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.tickerid
      },
      "alertcondition": {
          uses_context: true,
          args: ["condition","title","message"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.alertcondition
      },
      "alert": {
          uses_context: true,
          args: ["message","freq"],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: ui.alert
      },
      "location.abovebar": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.location["abovebar"]
      },
      "location.belowbar": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.location["belowbar"]
      },
      "location.top": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.location["top"]
      },
      "location.bottom": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.location["bottom"]
      },
      "location.absolute": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.location["absolute"]
      },
      "shape.xcross": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["xcross"]
      },
      "shape.cross": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["cross"]
      },
      "shape.triangleup": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["triangleup"]
      },
      "shape.triangledown": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["triangledown"]
      },
      "shape.flag": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["flag"]
      },
      "shape.circle": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["circle"]
      },
      "shape.arrowup": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["arrowup"]
      },
      "shape.arrowdown": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["arrowdown"]
      },
      "shape.labelup": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["labelup"]
      },
      "shape.labeldown": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["labeldown"]
      },
      "shape.square": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["square"]
      },
      "shape.diamond": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.shape["diamond"]
      },
      "size.auto": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.size["auto"]
      },
      "size.tiny": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.size["tiny"]
      },
      "size.small": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.size["small"]
      },
      "size.normal": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.size["normal"]
      },
      "size.large": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.size["large"]
      },
      "size.huge": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.size["huge"]
      },
      "currency.NONE": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["NONE"]
      },
      "currency.USD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["USD"]
      },
      "currency.EUR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["EUR"]
      },
      "currency.GBP": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["GBP"]
      },
      "currency.JPY": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["JPY"]
      },
      "currency.CHF": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["CHF"]
      },
      "currency.AUD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["AUD"]
      },
      "currency.CAD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["CAD"]
      },
      "currency.NZD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["NZD"]
      },
      "currency.HKD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["HKD"]
      },
      "currency.SGD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["SGD"]
      },
      "currency.INR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["INR"]
      },
      "currency.RUB": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["RUB"]
      },
      "currency.ZAR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["ZAR"]
      },
      "currency.TRY": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["TRY"]
      },
      "currency.KRW": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["KRW"]
      },
      "currency.BRL": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["BRL"]
      },
      "currency.CNY": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["CNY"]
      },
      "currency.DKK": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["DKK"]
      },
      "currency.ILS": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["ILS"]
      },
      "currency.MYR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["MYR"]
      },
      "currency.NOK": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["NOK"]
      },
      "currency.PHP": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["PHP"]
      },
      "currency.PLN": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["PLN"]
      },
      "currency.SEK": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["SEK"]
      },
      "currency.THB": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["THB"]
      },
      "currency.MXN": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["MXN"]
      },
      "currency.ARS": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["ARS"]
      },
      "currency.BTC": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["BTC"]
      },
      "currency.ETH": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["ETH"]
      },
      "currency.HUF": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["HUF"]
      },
      "currency.CZK": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["CZK"]
      },
      "currency.RON": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["RON"]
      },
      "currency.RSD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["RSD"]
      },
      "currency.ISK": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["ISK"]
      },
      "currency.IDR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["IDR"]
      },
      "currency.TWD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["TWD"]
      },
      "currency.VND": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["VND"]
      },
      "currency.PKR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["PKR"]
      },
      "currency.BDT": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["BDT"]
      },
      "currency.LKR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["LKR"]
      },
      "currency.KWD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["KWD"]
      },
      "currency.BHD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["BHD"]
      },
      "currency.QAR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["QAR"]
      },
      "currency.SAR": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["SAR"]
      },
      "currency.AED": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["AED"]
      },
      "currency.EGP": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["EGP"]
      },
      "currency.NGN": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["NGN"]
      },
      "currency.KES": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["KES"]
      },
      "currency.MAD": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["MAD"]
      },
      "currency.TND": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["TND"]
      },
      "currency.CLP": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["CLP"]
      },
      "currency.COP": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["COP"]
      },
      "currency.PEN": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["PEN"]
      },
      "currency.VES": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["VES"]
      },
      "currency.USDT": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.currency["USDT"]
      },
      "color_red": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_red
      },
      "color_green": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_green
      },
      "color_blue": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_blue
      },
      "color_orange": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_orange
      },
      "color_teal": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_teal
      },
      "color_navy": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_navy
      },
      "color_white": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_white
      },
      "color_black": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_black
      },
      "color_gray": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_gray
      },
      "color_purple": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.color_purple
      },
      "line": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.line
      },
      "histogram": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.histogram
      },
      "columns": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.columns
      },
      "circles": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.circles
      },
      "areabr": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.areabr
      },
      "linebr": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.linebr
      },
      "stepline": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.stepline
      },
      "area": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.area
      },
      "dotted": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.dotted
      },
      "dashed": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.dashed
      },
      "solid": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: ui.solid
      },
      "bid": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: v6_members.bid
      },
      "ask": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: v6_members.ask
      },
      "plot.linestyle_solid": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: v6_members.plot["linestyle_solid"]
      },
      "plot.linestyle_dashed": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: v6_members.plot["linestyle_dashed"]
      },
      "plot.linestyle_dotted": {
          uses_context: false,
          args: [],
          is_getter: false,
          returns: {"kind":"scalar","type":"any"},
          is_value: true,
          ref: v6_members.plot["linestyle_dotted"]
      },
      "syminfo.mincontract": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: v6_members.syminfo["mincontract"]
      },
      "syminfo.main_tickerid": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: v6_members.syminfo["main_tickerid"]
      },
      "syminfo.isin": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: v6_members.syminfo["isin"]
      },
      "syminfo.current_contract": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: v6_members.syminfo["current_contract"]
      },
      "syminfo.cftc_code": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: v6_members.syminfo["cftc_code"]
      },
      "timeframe.main_period": {
          uses_context: true,
          args: [],
          is_getter: true,
          returns: {"kind":"scalar","type":"any"},
          is_value: false,
          ref: v6_members.timeframe["main_period"]
      },
    };
}
