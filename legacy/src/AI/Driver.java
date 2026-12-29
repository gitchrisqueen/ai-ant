package AI;

import java.awt.Color;
import java.awt.Dimension;
import java.awt.Graphics;
import java.awt.Image;
import java.awt.Point;
import java.util.ArrayList;
import java.util.HashMap;

import AI.Utils.Utils;

public class Driver extends java.applet.Applet implements Runnable {

	private static Driver driver;
	private static Display display;
	private static int antID;
	private static DNA dna;
	public HashMap<Color, ArrayList<AntHill>> antHills;
	private int delay;
	private Thread animator;
	private Dimension offDimension;
	private Image offImage;
	private Graphics offGraphics;
	private boolean live;
	private int frameCount;

	public Driver() {
	}

	public static Driver instance() {
		if (driver == null) {
			driver = new Driver();
			// driver.init();
		}
		return driver;
	}

	public void init() {
		this.live = true;
		frameCount = 0;
		int fps = 50;
		delay = (fps > 0) ? (1000 / fps) : 100;
		antID = 0;
		display = Display.instance();
		dna = DNA.instance();
		this.setBackground(Color.orange.darker().darker());
		this.setSize(display.screenSize);
		this.setPreferredSize(display.screenSize);
		antHills = new HashMap<Color, ArrayList<AntHill>>();
		System.out.println("# of Phenotype Combinations "
				+ dna.instance().getTotalPossibleCombinations());

		// Create ant hills
		int max = 1;
		// Add Food
		addFood(max * 5);
		// addFood(1);
		for (int i = max; --i >= 0;) {
			creatAntHills();
			//createAnts(dna.getTotalPossibleCombinations());
			// createAnts(dna.getPhenotypeValuesCount(Phenotype.Color));
			createAnts(100);
			// createAnts(2);
		}
		System.out.printf("Create %d ants.\n", antID);
	}

	public void creatAntHills() {
		// Create ant hill for every possible color
		for (int i = dna.getPhenotypeValuesCount(Phenotype.Color); --i >= 0;) {
			Color c = (Color) dna.getDNAExpressionFromValue(Phenotype.Color, i);
			if (!antHills.containsKey(c)) {
				antHills.put(c, new ArrayList<AntHill>());
			}
			antHills.get(c).add(createAntHill(20, c, 20));
		}
	}

	private void addFood(int count) {
		for (int i = count; --i >= 0;) {
			new Food();
		}
	}

	private AntHill createAntHill(int health, Color c, int size) {
		AntHill hill;
		// Find random location
		Point centerPoint = new Point();
		centerPoint.setLocation(Display.screenSize.width / 2,
				Display.screenSize.height / 2);
		boolean goodLocation = true;
		Point location = Utils.instance().getPointFromCenter(
				centerPoint,
				AIConstatns.randomness.nextDouble()
						* ((Display.screenSize.width / 2) - 20),
				AIConstatns.randomness.nextInt(361));
		for (Color color : antHills.keySet()) {
			for (AntHill aHill : antHills.get(color)) {
				if (Utils.instance().getDistance(location,
						aHill.getItemLocation()) < (size + aHill
						.getAntHillSize())) {
					goodLocation = false;
					break;
				}
			}
		}
		if (goodLocation) {
			hill = new AntHill(health, c, location.getX(), location.getY(),
					size);
			System.out.println(hill.toString());

		} else {
			hill = createAntHill(health, c, size);
		}
		return hill;
	}

	public void createAnts(int count) {
		double[] ant = new double[dna.getNumOfPenotypes()]; // initial ant with
		// ant with
		// all
		dna.init(ant);
		AntHill currentHill;
		ArrayList<AntHill> hills;
		int direction = 0;
		for (int i = count; i-- > 0;) {
			antID++;
			dna.setDNAExpression(dna.phenotype.Id, AIConstatns.getId());
			dna.setDNAExpression(dna.phenotype.Health, 10);
			hills = antHills.get(dna.getDNAExpresion(Phenotype.Color));
			currentHill = hills.get(hills.size() - 1);
			dna.setDNAExpression(dna.phenotype.ColonyId, currentHill.getId());
			dna.setDNAExpression(dna.phenotype.Xpos, currentHill
					.getItemLocation().getX());
			dna.setDNAExpression(dna.phenotype.Ypos, currentHill
					.getItemLocation().getY());
			dna.setDNAExpression(dna.phenotype.SensingRange, 100);
			dna.setDNAExpression(dna.phenotype.Direction, direction);
			direction += 15;
			direction = direction % 360;
			// Create Random Priority List

			currentHill.addAnt(dna.getStrand());
			// printStrand(dna.getStrand());
			if (!dna.deviateStrand(ant.length - 1)) {
				dna.init(ant);
			}
		}
	}

	// Convert this to fill gui display
	public void printStrand(double[] strand) {
		String line = "[";
		for (int i = strand.length ; i-- >= 0;) {
			line += (strand[strand.length - i] + ",");
		}
		line = line.substring(0, line.length() - 1) + "]";
		System.out.println(line);
	}

	public boolean isLive() {
		return live;
	}

	public void setLive(boolean live) {
		this.live = live;
	}

	public void start() {
		// Wait for display to generate a few frames
		while (!display.startedCollisionChecks()) {
			display.simulate();
		}
		animator = new Thread(this);
		animator.start();
	}

	public void run() {
		// [removed: a published example's animation loop.
		// For each frame it called display.simulate() and repaint(), then waited, then added 1 to frameCount.]
	}

	public void stop() {
		System.out.println("Stopping");
		setLive(false);
		animator = null;
		offImage = null;
		offGraphics = null;
		antHills.clear();
		System.gc();
	}

	public void update(Graphics g) {
		// [removed: the same example's off-screen drawing. It called paintFrame.]
	}

	public void paint(Graphics g) {
		// [removed: the same example. It called update(g).]
	}

	public void paintFrame(Graphics g) {
		if (display.hasFrames()) {
			g.drawImage(display.getFrame(), 0, 0, null);
			g.setColor(Color.black);
			g.drawString("Frame: " + frameCount, 10, 20);
		}
	}

	public static void main(String[] args) {
		System.gc();
		// SwingUtilities.invokeLater(new Driver());
	}
}
