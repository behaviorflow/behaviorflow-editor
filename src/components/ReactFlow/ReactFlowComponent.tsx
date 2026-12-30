import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  MiniMap,
  Controls,
  ControlButton,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  Edge,
  Node,
  Connection,
  useReactFlow,
  useKeyPress,
  BackgroundVariant,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { BehaviorFlowNodeData } from "../nodes/BehaviorFlowNode";
import BehaviorFlowNode from "../nodes/BehaviorFlowNode";
import StartNode from "../nodes/StartNode";
import { BfNodeTypeAttributes, BfNodeTypeCategory } from "../../types";
import { ReactFlowNodeTypes, NodeColors } from "../../constants";
import { useNodeTypesContext } from "../../contexts";
import "./react-flow.css";
import { getLayoutedElements } from "./elkLayout";
import { Zap } from "lucide-react";

const SNAP_KEY = "Shift";
const MULTI_SELECT_KEY = "Control";
const GRID_SIZE = 15;

const reactFlowNodeTypes = {
  behaviorFlowNode: BehaviorFlowNode,
  startNode: StartNode, //todo: consider replacing with BehaviorFlowNode
};

export interface ReactFlowComponentProps {
  initialNodes: Node[];
  initialEdges: Edge[];
  showMiniMap: boolean;
  generateReactNode: (nodeData: any, position: { x: number; y: number }) => Node;
  onGraphUpdate: (nodes: Node[], edges: Edge[]) => void;
  graphOverride?: { nodes: Node[]; edges: Edge[] } | null;
  onImportApplied: () => void;
}

export default function ReactFlowContent({
  initialNodes,
  initialEdges,
  showMiniMap,
  generateReactNode,
  onGraphUpdate,
  graphOverride,
  onImportApplied,
}: ReactFlowComponentProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const isSnapping = useKeyPress(SNAP_KEY);
  const pendingLayoutRef = useRef(false);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  const pendingFitRef = useRef(false);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  const { getNodeTypeById } = useNodeTypesContext();

  const [isImporting, setIsImporting] = useState(false);

  const { screenToFlowPosition, fitView } = useReactFlow();

  const runLayout = useCallback(async () => {
    try {
      const { nodes: ln, edges: le } = await getLayoutedElements(nodesRef.current, edgesRef.current, getNodeTypeById);
      pendingFitRef.current = true;
      setNodes(ln);
      setEdges(le);
    } catch (err) {
      console.error("[ELK] Layout failed:", err);
    }
  }, [setNodes, setEdges, getNodeTypeById, fitView]);

  useEffect(() => {
    if (!pendingFitRef.current) return;
    pendingFitRef.current = false;
    fitView();
  }, [nodes, fitView]);

  useEffect(() => {
    if (!graphOverride) return;
    pendingLayoutRef.current = true;
    setIsImporting(true);
    // drop any sizes saved in the imported data, forcing a fresh measurement
    setNodes(graphOverride.nodes.map((n) => ({ ...n, measured: undefined })));
    setEdges(graphOverride.edges);
    onImportApplied();
  }, [graphOverride, setNodes, setEdges, onImportApplied]);

  useEffect(() => {
    if (!isImporting || !pendingLayoutRef.current) return;
    if (!nodes.every((n) => n.measured?.width && n.measured?.height)) return;
    pendingLayoutRef.current = false;

    runLayout().finally(() => {
      // give React Flow time to apply the new positions before revealing
      requestAnimationFrame(() => requestAnimationFrame(() => setIsImporting(false)));
    });
  }, [isImporting, nodes, runLayout]);

  // Call onGraphUpdate whenever nodes or edges change to propagate graph changes upward
  useEffect(() => {
    onGraphUpdate(nodes, edges);
  }, [nodes, edges, onGraphUpdate]);

  const onConnect = useCallback(
    (connection: Edge | Connection) => {
      const newEdge = { ...connection, type: "default" };
      setEdges((edges) => {
        // Enforce single connection per out-port handle.
        const edgesWithPrevRemoved = edges.filter(
          (edge) => !(edge.source === connection.source && edge.sourceHandle === connection.sourceHandle),
        );
        return addEdge(newEdge, edgesWithPrevRemoved);
      });
    },
    [setEdges],
  );

  const insertNode = useCallback(
    (nodeData: any, position: { x: number; y: number }) => {
      const newNode = generateReactNode(nodeData, position);
      setNodes((nds) => [...nds, newNode as any]);
    },
    [generateReactNode, setNodes],
  );

  const handleDragOver = (event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    const data = event.dataTransfer.getData("application/json");
    if (!data) return;
    try {
      const node = JSON.parse(data);
      if (node) {
        const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
        insertNode(node, position);
      }
    } catch (e) {
      console.error("Exception on drop:", e);
    }
  };

  const deleteKeyCode = ["Backspace", "Delete"];

  const hideCanvas = isImporting || !!graphOverride;

  return (
    <div className="react-flow-component">
      <ReactFlow
        style={{ opacity: hideCanvas ? 0 : 1 }}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        nodeTypes={reactFlowNodeTypes}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        deleteKeyCode={deleteKeyCode}
        selectionKeyCode={MULTI_SELECT_KEY}
        multiSelectionKeyCode={MULTI_SELECT_KEY}
        snapToGrid={isSnapping}
        snapGrid={[GRID_SIZE, GRID_SIZE]}
        fitView>
        <Controls>
          <ControlButton onClick={() => runLayout()} title="auto layout" aria-label="auto layout">
            <Zap />
          </ControlButton>
        </Controls>
        {showMiniMap && (
          <MiniMap
            pannable
            zoomable
            nodeColor={(node) => minimapNodeColor(node, getNodeTypeById)}
            nodeStrokeColor={minimapNodeStrokeColor}
            nodeStrokeWidth={4}
          />
        )}
        <Background color="#666666" variant={BackgroundVariant.Dots} gap={GRID_SIZE} size={1} />
      </ReactFlow>
    </div>
  );
}

function minimapNodeColor(node: Node, getNodeTypeById: (id: string) => BfNodeTypeAttributes | undefined) {
  switch (node.type) {
    case ReactFlowNodeTypes.BEHAVIOR_FLOW_NODE_REACT_FLOW_TYPE: {
      const nodeData = node.data as BehaviorFlowNodeData;
      const nodeType = getNodeTypeById(nodeData?.nodeAttributes?.nodeTypeId || "");
      const category = nodeType?.category as keyof typeof NodeColors.BfNodeCategoryColors;
      if (category && category in NodeColors.BfNodeCategoryColors) {
        return NodeColors.BfNodeCategoryColors[category];
      }
      console.warn(`[Node ${node.id}] Unknown category for minimap color: ${category}`);
      return NodeColors.BfNodeCategoryColors[BfNodeTypeCategory.Process];
    }
    case ReactFlowNodeTypes.START_NODE_REACT_FLOW_TYPE:
      return NodeColors.StartNodeColor;
    default:
      console.warn(`[Node ${node.id}] Unknown node type for minimap color: ${node.type}`);
      return NodeColors.BfNodeCategoryColors[BfNodeTypeCategory.Process];
  }
}

function minimapNodeStrokeColor(node: Node) {
  return node.selected ? "rgb(255, 227, 100)" : "transparent";
}
