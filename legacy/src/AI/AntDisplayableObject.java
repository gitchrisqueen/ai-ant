package AI;

import java.awt.Color;
import java.awt.Graphics;
import java.awt.Point;

import AI.Utils.Utils;

public class AntDisplayableObject implements Collidable {

	private double[] dna;
	private static Ant ant;
	private int attackCount = 0;
	private boolean flash, drawSensingRange = false;;

	public AntDisplayableObject(double[] dna) {
		ant = Ant.instance();
		this.dna = dna;
	}

	public Ant getAnt() {
		ant.initDNA(dna);
		return ant;
	}

	@Override
	public void colided(Collidable c) {
		getAnt().doCollisionResponse(this, c);
	}

	@Override
	public Point getItemLocation() {
		return getAnt().getLocation();
	}

	@Override
	public int getItemSize() {
		return (int) getAnt().getSize();
	}

	@Override
	public boolean isAlive() {
		return getAnt().isAlive();
	}

	@Override
	public CollidableType getType() {
		return CollidableType.Ant;
	}

	@Override
	public double getId() {
		return getAnt().getID();
	}

	@Override
	public void injure(Collidable attacker, double value) {
		getAnt().attackedBy(attacker, value);
		// System.out.println(this.toString()+" was attacked by "+attacker.toString());
		attackCount = 25;
		flash = true;
	}

	@Override
	public boolean isDanger(Collidable c) {
		return getAnt().getColony().isDanger(c);
	}

	@Override
	public boolean isFriend(Collidable c) {
		return getAnt().getColony().isFriend(c);
	}

	@Override
	public String toString() {
		return "Ant(" + getAnt().getID() + ")-Colony ID: "
				+ getAnt().getColonyID();
	}

	@Override
	public void simulate() {
		getAnt().simulate(this);

	}

	@Override
	public void paint(Graphics g) {
		if (getAnt().isAlive()) {
			int offset = (int) (ant.getSize() / 2.0);
			int size = (int) (ant.getSize() * 5.0);
			Color c = ant.getColor();
			if (!ant.isMale()) {
				c = c.darker().darker();
			}
			if (flash) {
				c = Color.yellow;
			}
			Utils.instance().draw(
					g,
					DisplayImages.instance().get(DisplayImages.ImageTypes.ant,
							c), ant.getDirection() + 45,
					ant.getXIntPos() - offset, ant.getYIntPos() - offset,
					ant.getXIntPos() - (size / 2),
					ant.getYIntPos() - (size / 2), size);
			g.setColor(c);
			if (drawSensingRange) {
				int range = (int) ant.getSensingRange();
				g.drawArc(ant.getXIntPos() - ((size / 2 + range) / 2), ant
						.getYIntPos()
						- ((size / 2 + range) / 2), range, range, 0, 360);
			}

			if (attackCount > 0) {
				flash = !flash;
				attackCount--;
			}

		} else {
			ant.getColony().removeAnt(this);
		}

	}
}
